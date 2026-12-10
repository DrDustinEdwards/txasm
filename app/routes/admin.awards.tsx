import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { Text } from "capsomer/react/text";
import { data, redirect, useActionData } from "react-router";
import { IntentForm } from "~/components/intent-form";
import { plural } from "@drdustinedwards/site-helpers/text";
import { AwardTextFields } from "~/components/award-fields";
import { Panel } from "capsomer/react/panel";
import { ButtonLink } from "capsomer/react/link";
import { Empty } from "capsomer/react/empty";
import { SortOrderField } from "~/components/sort-order-field";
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

export async function loader({ request, context }: Route.LoaderArgs) {
  await requireArea(request, "awards");
  const da = getDataAccess(context.get(cloudflareContext).env);
  const list = await da.awards.listAll();
  const counts = await Promise.all(
    list.map((a) => da.awardRecipients.listForAward(a.id).then((r) => r.length)),
  );
  const awards = list.map((a, i) => ({
    id: a.id,
    slug: a.slug,
    name: a.name,
    description: a.description,
    sortOrder: a.sortOrder,
    recipientCount: counts[i],
  }));
  return { awards };
}

export async function action({ request, context }: Route.ActionArgs) {
  const { actor } = await requireArea(request, "awards");
  const da = getDataAccess(context.get(cloudflareContext).env);
  const form = await readForm(request, FORM_LIMIT);
  const intent = String(form.get("intent") ?? "");

  try {
    if (intent === "create") {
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
  const { awards } = loaderData;
  const actionData = useActionData<typeof action>();
  const status = useActionStatus(actionData);

  return (
    <AdminPage title="Awards">
      <FormStatus status={status} />

      {awards.length === 0 ? (
        <Empty kind="nothing-yet" title="No awards yet." />
      ) : (
        <ul className="divided" aria-label="Awards">
          {awards.map((award) => (
            <li key={award.id} className="row-pad">
              <div className="cap-spread">
                <div className="cap-shrink">
                  <Text weight="strong">{award.name}</Text>
                  <Text size="small" tone="muted">
                    {award.slug} · {plural(award.recipientCount, "recipient")}
                  </Text>
                </div>
                <div className="cap-cluster">
                  <ButtonLink to={`/admin/awards/${award.slug}`} size="sm">
                    Manage<span className="cap-sr-only"> {award.name}</span>
                  </ButtonLink>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}

      <Panel title="Add an Award" id="add-award" headingId="add-award-heading">
        <IntentForm intent="create" submit="Add award" busy="Adding...">
          <AwardTextFields />
          <div className="short-field">
            <SortOrderField id="sortOrder" />
          </div>
        </IntentForm>
      </Panel>
    </AdminPage>
  );
}
