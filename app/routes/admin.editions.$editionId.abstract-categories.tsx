import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { Stack } from "capsomer/react/stack";
import { TextField } from "capsomer/react/field";
import { Form, redirect, useActionData, useNavigation } from "react-router";
import { Panel } from "capsomer/react/panel";
import { Text } from "capsomer/react/text";
import { Empty } from "capsomer/react/empty";
import { ButtonLink } from "capsomer/react/link";
import "~/styles/admin-pages.css";
import { EditionPageHead } from "~/components/edition-page-head";
import { SortOrderField } from "~/components/sort-order-field";
import type { Route } from "./+types/admin.editions.$editionId.abstract-categories";
import { pageTitle } from "~/lib/site-meta";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { requireAdmin } from "~/lib/auth.server";
import { getDataAccess } from "~/lib/data-access";
import { readForm } from "@dustinedwards/site-runtime/body";
import { formError, parseSortOrder, FORM_LIMIT } from "~/lib/form.server";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Abstract categories"));
}

export async function loader({ request, context, params }: Route.LoaderArgs) {
  const { actor } = await requireAdmin(request);
  const { env } = context.get(cloudflareContext);
  const da = getDataAccess(env);
  const edition = await da.editions.getById(actor, params.editionId);
  const categories = await da.abstractCategories.listForEdition(actor, params.editionId);
  return { edition, categories };
}

export async function action({ request, context, params }: Route.ActionArgs) {
  const { actor } = await requireAdmin(request);
  const form = await readForm(request, FORM_LIMIT);
  const intent = String(form.get("intent") ?? "");
  const da = getDataAccess(context.get(cloudflareContext).env);
  const back = `/admin/editions/${params.editionId}/abstract-categories`;

  try {
    if (intent === "remove") {
      const id = String(form.get("categoryId") ?? "");
      if (id) await da.abstractCategories.remove(actor, id);
      return redirect(back);
    }

    if (intent === "update" || intent === "create") {
      const name = String(form.get("name") ?? "");
      const sortOrder = parseSortOrder(form.get("sortOrder"));
      if (intent === "update") {
        await da.abstractCategories.update(actor, String(form.get("categoryId") ?? ""), {
          name,
          sortOrder,
        });
      } else {
        await da.abstractCategories.create(actor, {
          editionId: params.editionId,
          name,
          sortOrder,
        });
      }
      return redirect(back);
    }
  } catch (error) {
    return formError(error);
  }

  return { error: "Unknown action." };
}

export default function AbstractCategories({ loaderData }: Route.ComponentProps) {
  const { edition, categories } = loaderData;
  const actionData = useActionData<typeof action>();
  const navigation = useNavigation();
  const submitting = navigation.state === "submitting";
  const status = useActionStatus(actionData);

  return (
    <Stack gap={6}>
      <EditionPageHead title="Abstract categories" edition={edition} />
      <Text tone="muted">
        The topics an author picks from when submitting. Lower sort numbers come first in the list.
      </Text>

      <FormStatus status={status} />

      {categories.length === 0 ? (
        <Empty
          kind="nothing-yet"
          title="No categories yet. Authors cannot choose a topic until you add some."
          action={<ButtonLink to="#add-category">Add a category</ButtonLink>}
        />
      ) : (
        <ul className="divided" aria-label="Categories">
          {categories.map((category) => (
            <li key={category.id} className="row-pad">
              <div className="cap-cluster">
                <Form method="post" className="cap-cluster grow">
                  <input type="hidden" name="intent" value="update" />
                  <input type="hidden" name="categoryId" value={category.id} />
                  <input
                    name="name"
                    defaultValue={category.name}
                    required
                    aria-label={`Name of ${category.name}`}
                    className="cap-input grow"
                  />
                  <input
                    name="sortOrder"
                    type="number"
                    step="1"
                    defaultValue={category.sortOrder}
                    aria-label={`Sort number of ${category.name}`}
                    className="cap-input sort-num"
                  />
                  <button type="submit" className="cap-btn" data-size="sm">
                    Save
                  </button>
                </Form>
                <Form method="post">
                  <input type="hidden" name="intent" value="remove" />
                  <input type="hidden" name="categoryId" value={category.id} />
                  <button type="submit" className="cap-btn" data-variant="link" data-size="sm">
                    Remove<span className="cap-sr-only"> {category.name}</span>
                  </button>
                </Form>
              </div>
            </li>
          ))}
        </ul>
      )}

      <Panel title="Add a category" id="add-category">
        <Stack as={Form} method="post" noValidate>
          <input type="hidden" name="intent" value="create" />
          <div className="cap-grid" data-cols="2">
            <TextField
              id="name"
              label="Name"
              name="name"
              type="text"
              required
              placeholder="Environmental Microbiology"
            />
            <SortOrderField id="sortOrder" label="Sort number" />
          </div>
          <div className="cap-cluster">
            <button type="submit" disabled={submitting} className="cap-btn" data-variant="primary">
              {submitting ? "Adding..." : "Add category"}
            </button>
          </div>
        </Stack>
      </Panel>
    </Stack>
  );
}
