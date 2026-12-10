import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { data, redirect, useActionData } from "react-router";
import { AwardFields } from "~/components/award-fields";
import { AdminForm } from "~/components/admin-form";
import { AddPanel, useAddPanel } from "~/components/form-layout";
import { fieldErrorsOf } from "~/lib/field-errors";
import { requireFields } from "~/lib/admin-form.server";
import { ButtonLink, Link } from "capsomer/react/link";
import { AdminList, type ListColumn } from "~/components/list-view";
import { queryList, type ListSpec } from "~/lib/list-query";
import { Empty } from "capsomer/react/empty";
import type { Route } from "./+types/admin.awards";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { requireArea } from "~/lib/auth.server";
import { getDataAccess } from "~/lib/data-access";
import { AdminPage } from "~/components/admin-page";
import { pageTitle } from "~/lib/site-meta";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { readForm } from "@dustinedwards/site-runtime/body";
import { formError, parseSortOrder, FORM_LIMIT } from "~/lib/form.server";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Awards"));
}

type AwardRow = {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  sortOrder: number;
  recipientCount: number;
};

/** The table's address: ?q=&sort=&dir=&page=. */
const spec: ListSpec<AwardRow> = {
  search: (row) => `${row.name} ${row.slug}`,
  sorts: {
    order: (row) => row.sortOrder,
    name: (row) => row.name,
    recipients: (row) => row.recipientCount,
  },
  sort: { key: "order", dir: "asc" },
  perPage: 30,
};

export async function loader({ request, context }: Route.LoaderArgs) {
  await requireArea(request, "awards");
  const da = getDataAccess(context.get(cloudflareContext).env);
  const list = await da.awards.listAll();
  const counts = await Promise.all(
    list.map((a) => da.awardRecipients.listForAward(a.id).then((r) => r.length)),
  );
  const awards: AwardRow[] = list.map((a, i) => ({
    id: a.id,
    slug: a.slug,
    name: a.name,
    description: a.description,
    sortOrder: a.sortOrder,
    recipientCount: counts[i],
  }));
  const { matching: _matching, ...view } = queryList(awards, new URL(request.url), spec);
  return { list: view };
}

export async function action({ request, context }: Route.ActionArgs) {
  const { actor } = await requireArea(request, "awards");
  const da = getDataAccess(context.get(cloudflareContext).env);
  const form = await readForm(request, FORM_LIMIT);
  const intent = String(form.get("intent") ?? "");

  try {
    if (intent === "create") {
      requireFields(form, { name: "the award's name" });
      const created = await da.awards.create(actor, {
        slug: String(form.get("slug") ?? ""),
        name: String(form.get("name") ?? ""),
        namesakeBio: String(form.get("namesakeBio") ?? ""),
        description: String(form.get("description") ?? ""),
        sortOrder: parseSortOrder(form.get("sortOrder")),
      });
      return redirect(`/admin/awards/${created.slug}`);
    }
  } catch (error) {
    return formError(error);
  }

  return data({ error: "Unknown action." }, { status: 400 });
}

export default function AdminAwards({ loaderData }: Route.ComponentProps) {
  const { list } = loaderData;
  const actionData = useActionData<typeof action>();
  const status = useActionStatus(actionData);
  const add = useAddPanel(actionData);
  const errors = fieldErrorsOf(actionData);

  const columns: ListColumn<AwardRow>[] = [
    {
      key: "name",
      header: "Award",
      sortable: true,
      cell: (award) => (
        <>
          <Link to={`/admin/awards/${award.slug}`}>{award.name}</Link>
          <span className="sub">{award.slug}</span>
        </>
      ),
    },
    {
      key: "recipients",
      header: "Recipients",
      sortable: true,
      num: true,
      phone: "key",
      cell: (award) => award.recipientCount,
    },
    {
      key: "order",
      header: "Sort Order",
      sortable: true,
      num: true,
      drop: 1,
      cell: (award) => award.sortOrder,
    },
  ];

  return (
    <AdminPage
      title="Awards"
      actions={
        <button type="button" className="cap-btn" data-variant="primary" onClick={add.show}>
          Add Award
        </button>
      }
    >
      <FormStatus status={status} />

      <AddPanel open={add.open} title="Add Award" id="add-award">
        <AdminForm
          intent="create"
          submit="Add Award"
          busy="Adding..."
          onCancel={add.hide}
          errors={errors}
          post={actionData}
        >
          <AwardFields errors={errors} />
        </AdminForm>
      </AddPanel>

      <AdminList
        base="/admin/awards"
        spec={spec}
        view={list}
        columns={columns}
        caption="Awards"
        noun="awards"
        searchLabel="Search Awards"
        rowName={(award) => award.name}
        rowAction={(award) => (
          <ButtonLink to={`/admin/awards/${award.slug}`} size="sm">
            Manage<span className="cap-sr-only"> {award.name}</span>
          </ButtonLink>
        )}
        empty={<Empty kind="nothing-yet" title="No awards yet." />}
      />
    </AdminPage>
  );
}
