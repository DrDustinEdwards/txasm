import { AdminForm } from "~/components/admin-form";
import {
  AddPanel,
  FormSection,
  useAddPanel,
  useEditPanels,
  PanelButton,
} from "~/components/form-layout";
import { errorFor, fieldErrorsOf, type FieldError } from "~/lib/field-errors";
import { requireFields } from "~/lib/admin-form.server";
import { ConfirmForm } from "~/components/confirm-form";
import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { TextField } from "capsomer/react/field";
import { data, useActionData } from "react-router";
import { Empty } from "capsomer/react/empty";
import { Stack } from "capsomer/react/stack";
import { AdminList, type AdminListColumn } from "~/components/admin-list";
import { EditToggle } from "~/components/row-edit";
import { PLAIN_SPEC, plainView } from "capsomer/behavior/admin-list";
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
  const { actor } = await requireArea(request, "meetings", params.editionId);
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
      const suffix = intent === "update" ? `-${String(form.get("categoryId") ?? "")}` : "-new";
      requireFields(form, { name: "the category's name" }, suffix);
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
      return { ok: "Category added." };
    }
  } catch (error) {
    return formError(error);
  }

  return data({ error: "Unknown action." }, { status: 400 });
}

function CategoryFields({
  category,
  errors,
}: {
  category?: { id: string; name: string; sortOrder: number };
  errors: FieldError[];
}) {
  const idBase = category ? category.id : "new";
  const nameId = `name-${idBase}`;
  return (
    <FormSection>
      <TextField
        id={nameId}
        label="Name"
        name="name"
        type="text"
        required
        defaultValue={category?.name ?? ""}
        error={errorFor(errors, nameId)}
      />
      <SortOrderField
        id={`sort-${idBase}`}
        defaultValue={category?.sortOrder}
        help="Categories are listed lowest number first."
      />
    </FormSection>
  );
}

export default function AbstractCategories({ loaderData }: Route.ComponentProps) {
  const { edition, categories } = loaderData;
  const actionData = useActionData<typeof action>();
  const status = useActionStatus(actionData);
  const { open, toggle } = useEditPanels(actionData);
  const add = useAddPanel(actionData, "create");
  const errors = fieldErrorsOf(actionData);

  // A meeting has a handful of categories, so the table has no search or paging.
  const columns: AdminListColumn<(typeof categories)[number]>[] = [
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
        <PanelButton panel={add} primary>
          Add Category
        </PanelButton>
      }
    >
      <FormStatus status={status} />

      <AddPanel open={add.open} title="Add Category" id="add-category">
        <AdminForm
          intent="create"
          submit="Add Category"
          busy="Adding..."
          onCancel={add.hide}
          errors={errors}
          scope="-new"
          post={actionData}
        >
          <CategoryFields errors={errors} />
        </AdminForm>
      </AddPanel>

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
            <Stack gap={6}>
              <AdminForm
                intent="update"
                fields={{ categoryId: category.id }}
                submit="Save Category"
                busy="Saving..."
                onCancel={() => toggle(category.id)}
                errors={errors}
                scope={`-${category.id}`}
                post={actionData}
              >
                <CategoryFields category={category} errors={errors} />
              </AdminForm>
              <div>
                <ConfirmForm
                  intent="remove"
                  fields={{ categoryId: category.id }}
                  variant="default"
                  confirm={{
                    title: `Remove ${category.name}?`,
                    body: [
                      "The category is deleted. One that abstracts already use cannot be removed.",
                    ],
                    action: "Remove Category",
                  }}
                >
                  Remove<span className="cap-sr-only"> {category.name}</span>
                </ConfirmForm>
              </div>
            </Stack>
          ) : null
        }
        empty={<Empty kind="nothing-yet" title="No categories yet." />}
      />
    </AdminPage>
  );
}
