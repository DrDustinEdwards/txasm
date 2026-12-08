import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { Text, Title } from "capsomer/react/text";
import { Stack } from "capsomer/react/stack";
import { Form, redirect, useActionData, useNavigation } from "react-router";
import { Panel } from "capsomer/react/panel";
import { ButtonLink, Link } from "capsomer/react/link";
import { Empty } from "capsomer/react/empty";
import { SortOrderField } from "~/components/sort-order-field";
import type { Route } from "./+types/admin.awards";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { requireAdmin } from "~/lib/auth.server";
import { getDataAccess } from "~/lib/data-access";
import { pageTitle } from "~/lib/site-meta";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { readForm } from "@dustinedwards/site-runtime/body";
import { formError, parseSortOrder, FORM_LIMIT } from "~/lib/form.server";
import { confirmSubmit } from "capsomer/behavior/confirm-dialog";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Awards"));
}

export async function loader({ request, context }: Route.LoaderArgs) {
  await requireAdmin(request);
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
  const { actor } = await requireAdmin(request);
  const da = getDataAccess(context.get(cloudflareContext).env);
  const form = await readForm(request, FORM_LIMIT);
  const intent = String(form.get("intent") ?? "");

  try {
    if (intent === "remove") {
      const id = String(form.get("awardId") ?? "");
      if (id) await da.awards.remove(actor, id);
      return redirect("/admin/awards");
    }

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

  return { error: "Unknown action." };
}

export default function AdminAwards({ loaderData }: Route.ComponentProps) {
  const { awards } = loaderData;
  const actionData = useActionData<typeof action>();
  const navigation = useNavigation();
  const submitting = navigation.state === "submitting";
  const status = useActionStatus(actionData);

  return (
    <Stack gap={7}>
      <Stack as="header" gap={3}>
        <Title as="h1" size={2}>
          Awards
        </Title>
      </Stack>

      <FormStatus status={status} />

      {awards.length === 0 ? (
        <Empty
          kind="nothing-yet"
          title="No awards yet."
          action={<ButtonLink to="#add-award-heading">Add an award</ButtonLink>}
        />
      ) : (
        <ul className="divided" aria-label="Awards">
          {awards.map((award) => (
            <li key={award.id} className="row-pad">
              <div className="cap-spread">
                <div className="cap-shrink">
                  <Text as={Link} to={`/admin/awards/${award.slug}`} weight="strong">
                    {award.name}
                  </Text>
                  <Text size="small" tone="muted">
                    {award.slug} &middot; {award.recipientCount}{" "}
                    {award.recipientCount === 1 ? "recipient" : "recipients"}
                  </Text>
                </div>
                <div className="cap-cluster">
                  <ButtonLink to={`/admin/awards/${award.slug}`} size="sm">
                    Manage<span className="cap-sr-only"> {award.name}</span>
                  </ButtonLink>
                  <Form method="post">
                    <input type="hidden" name="intent" value="remove" />
                    <input type="hidden" name="awardId" value={award.id} />
                    <button
                      type="submit"
                      onClick={(e) =>
                        confirmSubmit(e, {
                          title: `Remove ${award.name} and all its recipients?`,
                          action: "Remove award",
                        })
                      }
                      className="cap-btn"
                      data-variant="link"
                      data-size="sm"
                    >
                      Remove<span className="cap-sr-only"> {award.name}</span>
                    </button>
                  </Form>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}

      <Panel title="Add an award" id="add-award" headingId="add-award-heading">
        <Stack as={Form} method="post" noValidate>
          <input type="hidden" name="intent" value="create" />
          <div className="cap-grid" data-cols="2">
            <Stack gap={2}>
              <label htmlFor="name" className="cap-field-label">
                Name
              </label>
              <input id="name" name="name" type="text" required className="cap-input" />
            </Stack>
            <Stack gap={2}>
              <label htmlFor="slug" className="cap-field-label">
                Slug
              </label>
              <input
                id="slug"
                name="slug"
                type="text"
                placeholder="s-e-sulkin-award"
                className="cap-input"
              />
              <Text size="tiny" tone="muted">
                Leave blank to derive from the name.
              </Text>
            </Stack>
          </div>
          <Stack gap={2}>
            <label htmlFor="namesakeBio" className="cap-field-label">
              Namesake bio
            </label>
            <textarea id="namesakeBio" name="namesakeBio" rows={2} className="cap-input" />
          </Stack>
          <Stack gap={2}>
            <label htmlFor="description" className="cap-field-label">
              Description
            </label>
            <textarea id="description" name="description" rows={2} className="cap-input" />
            <Text size="tiny" tone="muted">
              Bio and description support italics, superscript, and subscript.
            </Text>
          </Stack>
          <div className="short-field">
            <SortOrderField id="sortOrder" />
          </div>
          <button type="submit" disabled={submitting} className="cap-btn" data-variant="primary">
            {submitting ? "Adding..." : "Add award"}
          </button>
        </Stack>
      </Panel>
    </Stack>
  );
}
