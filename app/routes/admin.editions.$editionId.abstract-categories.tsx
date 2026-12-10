import { IntentForm, useResetKey } from "~/components/intent-form";
import { ConfirmForm } from "~/components/confirm-form";
import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { TextField } from "capsomer/react/field";
import { data, useActionData } from "react-router";
import { Panel } from "capsomer/react/panel";
import { Empty } from "capsomer/react/empty";
import { ButtonLink } from "capsomer/react/link";
import { Stack } from "capsomer/react/stack";
import { AdminList, type ListColumn } from "~/components/list-view";
import { EditToggle, useOpenRows } from "~/components/row-edit";
import { PLAIN_SPEC, plainView } from "~/lib/list-query";
import "~/styles/admin-pages.css";
import { AdminPage } from "~/components/admin-page";
import { SortOrderField } from "~/components/sort-order-field";
import type { Route } from "./+types/admin.editions.$editionId.abstract-categories";
import { pageTitle } from "~/lib/site-meta";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { requireArea, requireAreaEdition } from "~/lib/auth.server";
import { getDataAccess } from "~/lib/data-access";
import { readForm } from "@dustinedwards/site-runtime/body";
import { formError, parseSortOrder, FORM_LIMIT } from "~/lib/form.server";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Abstract Categories"));
}

export async function loader({ request, params }: Route.LoaderArgs) {
  const { actor, da, edition } = await requireAreaEdition(request, "meetings", params.editionId);
  const categories = await da.abstractCategories.listForEdition(actor, params.editionId);
  return { edition, categories };
}

export async function action({ request, context, params }: Route.ActionArgs) {
  const { actor } = await requireArea(request, "meetings");
  const form = await readForm(request, FORM_LIMIT);
  const intent = String(form.get("intent") ?? "");
  const da = getDataAccess(context.get(cloudflareContext).env);

  try {
    if (intent === "remove") {
      const id = String(form.get("categoryId") ?? "");
      await da.abstractCategories.remove(actor, id);
      return { ok: "Category removed." };
    }

    if (intent === "update" || intent === "create") {
      const name = String(form.get("name") ?? "");
      const sortOrder = parseSortOrder(form.get("sortOrder"));
      if (intent === "update") {
        await da.abstractCategories.update(actor, String(form.get("categoryId") ?? ""), {
          name,
          sortOrder,
        });
        return { ok: "Category saved." };
      }
      await da.abstractCategories.create(actor, {
        editionId: params.editionId,
        name,
        sortOrder,
      });
      return { ok: "Category added.", added: true };
    }
  } catch (error) {
    return formError(error);
  }

  return data({ error: "Unknown action." }, { status: 400 });
}

export default function AbstractCategories({ loaderData }: Route.ComponentProps) {
  const { edition, categories } = loaderData;
  const actionData = useActionData<typeof action>();
  const status = useActionStatus(actionData);
  const addKey = useResetKey(actionData, !!actionData && "added" in actionData);
  const { open, toggle } = useOpenRows();

  // A meeting has a handful of categories, so the table has no search or paging.
  const columns: ListColumn<(typeof categories)[number]>[] = [
    { key: "name", header: "Name", cell: (category) => category.name },
    {
      key: "order",
      header: "Sort Order",
      num: true,
      phone: "key",
      cell: (category) => category.sortOrder,
    },
  ];

  return (
    <AdminPage
      title="Abstract Categories"
      edition={edition}
      actions={
        <ButtonLink to="#add-category" variant="primary">
          Add a Category
        </ButtonLink>
      }
    >
      <FormStatus status={status} />

      <AdminList
        base={`/admin/editions/${edition.id}/abstract-categories`}
        spec={PLAIN_SPEC}
        view={plainView(categories)}
        columns={columns}
        caption="Abstract categories"
        noun="categories"
        searchLabel="Search Categories"
        rowName={(category) => category.name}
        rowAction={(category) => (
          <EditToggle
            open={open.has(category.id)}
            onToggle={() => toggle(category.id)}
            subject={category.name}
          />
        )}
        rowDetail={(category) =>
          open.has(category.id) ? (
            <Stack gap={4}>
              <IntentForm
                intent="update"
                fields={{ categoryId: category.id }}
                submit="Save Category"
                size="sm"
                inline
              >
                <TextField
                  id={`name-${category.id}`}
                  name="name"
                  label={`Name of ${category.name}`}
                  labelHidden
                  defaultValue={category.name}
                  required
                />
                <SortOrderField
                  id={`sort-${category.id}`}
                  label={`Sort Order of ${category.name}`}
                  labelHidden
                  defaultValue={category.sortOrder}
                />
              </IntentForm>
              <div>
                <ConfirmForm
                  intent="remove"
                  fields={{ categoryId: category.id }}
                  variant="default"
                  confirm={{ title: `Remove ${category.name}?`, action: "Remove Category" }}
                >
                  Remove<span className="cap-sr-only"> {category.name}</span>
                </ConfirmForm>
              </div>
            </Stack>
          ) : null
        }
        empty={<Empty kind="nothing-yet" title="No categories yet." />}
      />

      <Panel title="Add a Category" id="add-category">
        <IntentForm key={addKey} intent="create" submit="Add Category" busy="Adding...">
          <div className="cap-grid" data-cols="2">
            <TextField
              id="name"
              label="Name"
              name="name"
              type="text"
              required
              placeholder="Environmental Microbiology"
            />
            <SortOrderField id="sortOrder" label="Sort Order" />
          </div>
        </IntentForm>
      </Panel>
    </AdminPage>
  );
}
