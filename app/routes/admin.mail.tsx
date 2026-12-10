import { Text } from "capsomer/react/text";
import { Empty } from "capsomer/react/empty";
import { Pill } from "capsomer/react/status";
import { AdminList, type ListColumn } from "~/components/list-view";
import { PLAIN_SPEC, plainView } from "~/lib/list-query";
import { TextField } from "capsomer/react/field";
import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { useActionData } from "react-router";
import type { Route } from "./+types/admin.mail";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { readForm } from "@dustinedwards/site-runtime/body";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { requireAdmin } from "~/lib/auth.server";
import { getDataAccess } from "~/lib/data-access";
import { FORM_LIMIT, runAdminIntent } from "~/lib/form.server";
import { AdminPage } from "~/components/admin-page";
import { ConfirmForm } from "~/components/confirm-form";
import { AdminForm } from "~/components/admin-form";
import { AddPanel, FormSection, useAddPanel } from "~/components/form-layout";
import { errorFor, fieldErrorsOf } from "~/lib/field-errors";
import { requireFields } from "~/lib/admin-form.server";
import { pageTitle } from "~/lib/site-meta";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Email Forwards"));
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const { actor } = await requireAdmin(request);
  const env = context.get(cloudflareContext).env;
  const { rows, officers } = await getDataAccess(env).mailForwards.list(actor);
  const domain = (env.EMAIL_FROM ?? "").split("@")[1] ?? "";
  return { rows, officers, domain };
}

export async function action({ request, context }: Route.ActionArgs) {
  const { actor } = await requireAdmin(request);
  const da = getDataAccess(context.get(cloudflareContext).env);
  const form = await readForm(request, FORM_LIMIT);
  const text = (name: string) => String(form.get(name) ?? "");
  return runAdminIntent(text("intent"), "/admin/mail", {
    add: () => {
      requireFields(form, { address: "the address", destination: "the address to forward to" });
      return da.mailForwards.add(actor, {
        address: text("address"),
        destination: text("destination"),
      });
    },
    "add-officers": () => {
      requireFields(form, { address: "the address" }, "-officers");
      return da.mailForwards.add(actor, { address: text("address") });
    },
    remove: () => da.mailForwards.remove(actor, text("id")),
  });
}

export default function AdminMail({ loaderData }: Route.ComponentProps) {
  const { rows, officers, domain } = loaderData;
  const actionData = useActionData<typeof action>();
  const status = useActionStatus(actionData);
  const add = useAddPanel(actionData);
  const officersAdd = useAddPanel(actionData);
  const errors = fieldErrorsOf(actionData);

  // A site has a few addresses, so the table has no search or paging. An address with several inboxes has a row for each.
  const columns: ListColumn<(typeof rows)[number]>[] = [
    { key: "address", header: "Address", cell: (row) => `${row.address}@${domain}` },
    {
      key: "to",
      header: "Forwards To",
      phone: "key",
      cell: (row) =>
        row.destination ? (
          row.destination
        ) : (
          <>
            <Pill tone="info">Every Current Officer</Pill>
            <span className="sub">
              {officers.length > 0
                ? officers.join(", ")
                : "No officer on the Branch Officers page has an email yet."}
            </span>
          </>
        ),
    },
  ];

  return (
    <AdminPage
      title="Email Forwards"
      actions={
        <>
          <button type="button" className="cap-btn" onClick={officersAdd.show}>
            Add Officers Address
          </button>
          <button type="button" className="cap-btn" data-variant="primary" onClick={add.show}>
            Add Forward
          </button>
        </>
      }
    >
      <FormStatus status={status} />

      <AddPanel open={add.open} title="Add Forward" id="add-forward">
        <AdminForm
          intent="add"
          submit="Add Forward"
          busy="Adding..."
          onCancel={add.hide}
          errors={errors}
          post={actionData}
        >
          <FormSection title="Forward">
            <TextField
              id="address"
              name="address"
              label="Address"
              help={`The part before @${domain}, such as admin.`}
              autoComplete="off"
              required
              error={errorFor(errors, "address")}
            />
            <TextField
              id="destination"
              name="destination"
              label="Forward To"
              type="email"
              autoComplete="off"
              required
              error={errorFor(errors, "destination")}
            />
          </FormSection>
        </AdminForm>
      </AddPanel>

      <AddPanel open={officersAdd.open} title="Add Address for All Officers" id="add-officers">
        <AdminForm
          intent="add-officers"
          submit="Add Officers Address"
          busy="Adding..."
          onCancel={officersAdd.hide}
          errors={errors}
          post={actionData}
        >
          <FormSection title="Officers Address">
            <TextField
              id="address-officers"
              name="address"
              label="Address"
              help="Reaches the email of every current officer on the Branch Officers page, and follows that page as officers change."
              autoComplete="off"
              required
              error={errorFor(errors, "address-officers")}
            />
          </FormSection>
        </AdminForm>
      </AddPanel>
      <Text tone="muted">
        Mail sent to an address here is forwarded to the inboxes listed under it. An inbox receives
        mail only after its owner has opened the verification email Cloudflare sends when the inbox
        is added in Cloudflare Email Routing.
      </Text>

      <AdminList
        base="/admin/mail"
        spec={PLAIN_SPEC}
        view={plainView(rows)}
        columns={columns}
        caption="Email forwards"
        noun="forwards"
        searchLabel="Search Forwards"
        rowName={(row) => `${row.address}@${domain}`}
        rowAction={(row) => {
          const label = row.destination ?? "every current officer";
          return (
            <ConfirmForm
              intent="remove"
              fields={{ id: row.id }}
              variant="default"
              confirm={{
                title: `Stop forwarding ${row.address}@${domain} to ${label}?`,
                body: [
                  `Mail sent to ${row.address}@${domain} no longer reaches ${label}. Mail already forwarded is not affected.`,
                ],
                action: "Remove Forward",
              }}
            >
              Remove
              <span className="cap-sr-only">
                {" "}
                {label} from {row.address}@{domain}
              </span>
            </ConfirmForm>
          );
        }}
        empty={<Empty kind="nothing-yet" title="No addresses yet." />}
      />
    </AdminPage>
  );
}
