import { IntentForm } from "~/components/intent-form";
import { ConfirmForm } from "~/components/confirm-form";
import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { Stack } from "capsomer/react/stack";
import { useActionData } from "react-router";
import { TextField } from "capsomer/react/field";
import { Text } from "capsomer/react/text";
import { Empty } from "capsomer/react/empty";
import "~/styles/admin-pages.css";
import type { Route } from "./+types/admin.people.schools";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { requireArea } from "~/lib/auth.server";
import { getDataAccess } from "~/lib/data-access";
import { AdminPage } from "~/components/admin-page";
import { pageTitle } from "~/lib/site-meta";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { readForm } from "@dustinedwards/site-runtime/body";
import { runAdminIntent, FORM_LIMIT } from "~/lib/form.server";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "School Names"));
}

// Other ways a school is printed (an abbreviation, an older name, another spelling). Matching names to people reads
// each as the school beside it.
export async function loader({ request, context }: Route.LoaderArgs) {
  const { actor } = await requireArea(request, "people");
  const da = getDataAccess(context.get(cloudflareContext).env);
  return { aliases: await da.institutionAliases.list(actor) };
}

export async function action({ request, context }: Route.ActionArgs) {
  const { actor } = await requireArea(request, "people");
  const { institutionAliases } = getDataAccess(context.get(cloudflareContext).env);
  const form = await readForm(request, FORM_LIMIT);
  const text = (name: string) => String(form.get(name) ?? "");
  return runAdminIntent(text("intent"), "/admin/people/schools", {
    create: () => institutionAliases.create(actor, { alias: text("alias"), name: text("name") }),
    remove: () => institutionAliases.remove(actor, text("id")),
  });
}

export default function AdminSchoolNames({ loaderData }: Route.ComponentProps) {
  const { aliases } = loaderData;
  const status = useActionStatus(useActionData<typeof action>());
  return (
    <AdminPage title="School Names" crumbs={[{ label: "People", href: "/admin/people" }]}>
      <FormStatus status={status} />
      <IntentForm intent="create" submit="Add" busy="Adding...">
        <div className="cap-grid" data-cols="2">
          <TextField id="alias" name="alias" label="Also written" placeholder="UTSA" />
          <TextField
            id="name"
            name="name"
            label="School"
            placeholder="University of Texas at San Antonio"
          />
        </div>
      </IntentForm>
      {aliases.length === 0 ? (
        <Empty kind="nothing-yet" title="No other spellings listed yet." />
      ) : (
        <ul className="divided" aria-label="Other spellings, by school">
          {aliases.map((a) => (
            <li key={a.id} className="row-pad">
              <div className="cap-spread">
                <Stack gap={1}>
                  <strong>{a.alias}</strong>
                  <Text as="span" size="small" tone="muted">
                    {a.name}
                  </Text>
                </Stack>
                <ConfirmForm
                  intent="remove"
                  fields={{ id: a.id }}
                  confirm={{ title: `Remove ${a.alias}?`, action: "Remove" }}
                >
                  Remove<span className="cap-sr-only"> {a.alias}</span>
                </ConfirmForm>
              </div>
            </li>
          ))}
        </ul>
      )}
    </AdminPage>
  );
}
