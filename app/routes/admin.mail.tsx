import { Stack } from "capsomer/react/stack";
import { Text } from "capsomer/react/text";
import { Empty } from "capsomer/react/empty";
import { Panel } from "capsomer/react/panel";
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
import { IntentForm } from "~/components/intent-form";
import { pageTitle } from "~/lib/site-meta";
import "~/styles/member.css";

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
    add: () =>
      da.mailForwards.add(actor, { address: text("address"), destination: text("destination") }),
    "add-officers": () => da.mailForwards.add(actor, { address: text("address") }),
    remove: () => da.mailForwards.remove(actor, text("id")),
  });
}

export default function AdminMail({ loaderData }: Route.ComponentProps) {
  const { rows, officers, domain } = loaderData;
  const status = useActionStatus(useActionData<typeof action>());
  const addresses = [...new Set(rows.map((row) => row.address))];

  return (
    <AdminPage title="Email Forwards" narrow>
      <FormStatus status={status} />
      <Text tone="muted">
        Mail sent to an address here is forwarded to the inboxes listed under it. An inbox receives
        mail only after its owner has opened the verification email Cloudflare sends when the inbox
        is added in Cloudflare Email Routing.
      </Text>

      {addresses.length === 0 ? (
        <Empty kind="nothing-yet" title="No addresses yet." />
      ) : (
        <Stack as="ul" gap={4}>
          {addresses.map((address) => (
            <li key={address}>
              <Panel title={`${address}@${domain}`}>
                <ul className="member-rows">
                  {rows
                    .filter((row) => row.address === address)
                    .map((row) => {
                      const label = row.destination ?? "Every current officer";
                      return (
                        <li key={row.id}>
                          <div className="member-row-main">
                            <span>{label}</span>
                            {row.destination ? null : (
                              <Text size="small" tone="muted">
                                {officers.length > 0
                                  ? officers.join(", ")
                                  : "No officer on the Branch Officers page has an email yet."}
                              </Text>
                            )}
                          </div>
                          <ConfirmForm
                            intent="remove"
                            fields={{ id: row.id }}
                            variant="default"
                            label={`Remove ${label} from ${address}@${domain}`}
                            confirm={{
                              title: `Stop forwarding ${address}@${domain} to ${label}?`,
                              action: "Remove",
                            }}
                          >
                            Remove
                          </ConfirmForm>
                        </li>
                      );
                    })}
                </ul>
              </Panel>
            </li>
          ))}
        </Stack>
      )}

      <Panel title="Add a Forward">
        <IntentForm intent="add" submit="Add forward" gap={3}>
          <TextField
            id="forward-address"
            name="address"
            label="Address"
            help={`The part before @${domain}, such as admin.`}
            autoComplete="off"
            required
          />
          <TextField
            id="forward-destination"
            name="destination"
            label="Forward to"
            type="email"
            autoComplete="off"
            required
          />
        </IntentForm>
      </Panel>

      <Panel title="Add an Address for All Officers">
        <IntentForm intent="add-officers" submit="Add officers address" gap={3}>
          <TextField
            id="officers-address"
            name="address"
            label="Address"
            help="Reaches the email of every current officer on the Branch Officers page, and follows that page as officers change."
            autoComplete="off"
            required
          />
        </IntentForm>
      </Panel>
    </AdminPage>
  );
}
