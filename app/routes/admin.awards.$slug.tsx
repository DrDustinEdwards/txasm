import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { Stack } from "capsomer/react/stack";
import { Text, Title } from "capsomer/react/text";
import { Empty } from "capsomer/react/empty";
import { data, redirect, useActionData } from "react-router";
import { AwardFields } from "~/components/award-fields";
import { AdminForm } from "~/components/admin-form";
import { AddPanel, DangerSection, useAddPanel, PanelButton } from "~/components/form-layout";
import { fieldErrorsOf } from "~/lib/field-errors";
import { requireFields } from "~/lib/admin-form.server";
import { plural } from "@drdustinedwards/site-helpers/text";
import { Pill } from "capsomer/react/status";
import { joinMeta, spaceSlashes } from "~/lib/format";
import { ButtonLink } from "capsomer/react/link";
import { AdminList, type AdminListColumn } from "~/components/admin-list";
import { queryList, type ListSpec } from "capsomer/behavior/admin-list";
import type { Route } from "./+types/admin.awards.$slug";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { requireArea } from "~/lib/auth.server";
import { getDataAccess, type AwardRecipientView } from "~/lib/data-access";
import { AdminPage } from "~/components/admin-page";
import { pageTitle } from "~/lib/site-meta";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { readForm } from "@dustinedwards/site-runtime/body";
import { formError, parseSortOrder, FORM_LIMIT } from "~/lib/form.server";
import { ConfirmForm } from "~/components/confirm-form";
import { ABSTRACT_FORMATS, STUDENT_LEVELS } from "~/lib/vocab";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Manage Award"));
}

/** The recipients table's address: ?q=&year=&sort=&dir=&page=. The years are the ones this award has. */
function specFor(years: readonly string[]): ListSpec<AwardRecipientView> {
  return {
    search: (row) =>
      `${row.personName} ${row.institution ?? ""} ${row.mentor ?? ""} ${row.category ?? ""} ${row.placement ?? ""}`,
    filters: [
      {
        key: "year",
        label: "Year",
        options: [
          { value: "all", label: "All Years", test: () => true },
          ...years.map((year) => ({
            value: year,
            label: year,
            test: (row: AwardRecipientView) => row.year === year,
          })),
        ],
      },
    ],
    sorts: {
      year: (row) => row.year,
      name: (row) => row.personName,
      institution: (row) => row.institution,
      placement: (row) => row.placement,
    },
    sort: { key: "year", dir: "desc" },
    perPage: 30,
  };
}

export async function loader({ request, context, params }: Route.LoaderArgs) {
  await requireArea(request, "awards");
  const da = getDataAccess(context.get(cloudflareContext).env);
  const { award } = await da.awards.getBySlug(params.slug);
  const recipients = await da.awardRecipients.listForAward(award.id);
  const years = [...new Set(recipients.map((recipient) => recipient.year))].sort().reverse();
  const { matching: _matching, ...list } = queryList(
    recipients,
    new URL(request.url),
    specFor(years),
  );
  return {
    award: {
      id: award.id,
      slug: award.slug,
      name: award.name,
      namesakeBio: award.namesakeBio,
      description: award.description,
      sortOrder: award.sortOrder,
      forStudents: award.forStudents,
      competitionLevel: award.competitionLevel,
      competitionFormat: award.competitionFormat,
      categoryLine: award.categoryLine,
    },
    list,
    years,
  };
}

export async function action({ request, context, params }: Route.ActionArgs) {
  const { actor } = await requireArea(request, "awards");
  const da = getDataAccess(context.get(cloudflareContext).env);
  const form = await readForm(request, FORM_LIMIT);
  const intent = String(form.get("intent") ?? "");

  try {
    const { award } = await da.awards.getBySlug(params.slug);

    if (intent === "award-update") {
      requireFields(form, { name: "the award's name" });
      const updated = await da.awards.update(actor, award.id, {
        name: String(form.get("name") ?? ""),
        slug: String(form.get("slug") ?? ""),
        namesakeBio: String(form.get("namesakeBio") ?? ""),
        description: String(form.get("description") ?? ""),
        sortOrder: parseSortOrder(form.get("sortOrder")),
        forStudents: form.get("forStudents") === "on",
        competitionLevel: STUDENT_LEVELS.find((l) => l === form.get("competitionLevel")) ?? null,
        competitionFormat:
          ABSTRACT_FORMATS.find((f) => f === form.get("competitionFormat")) ?? null,
        categoryLine: String(form.get("categoryLine") ?? ""),
      });
      return redirect(`/admin/awards/${updated?.slug ?? params.slug}`);
    }

    if (intent === "remove") {
      await da.awards.remove(actor, award.id);
      return redirect("/admin/awards");
    }

    if (intent === "recipient-remove") {
      await da.awardRecipients.remove(actor, String(form.get("recipientId") ?? ""));
      return { ok: "Recipient removed." };
    }
  } catch (error) {
    return formError(error);
  }

  return data({ error: "Unknown action." }, { status: 400 });
}

export default function AdminAwardDetail({ loaderData }: Route.ComponentProps) {
  const { award, list, years } = loaderData;
  const actionData = useActionData<typeof action>();
  const status = useActionStatus(actionData);
  const edit = useAddPanel(actionData, "award-update");
  const errors = fieldErrorsOf(actionData);
  const base = `/admin/awards/${award.slug}`;

  const columns: AdminListColumn<AwardRecipientView>[] = [
    {
      key: "name",
      header: "Recipient",
      sortable: true,
      cell: (recipient) => (
        <>
          {recipient.personName}
          <span className="sub phone-sub">
            {joinMeta([recipient.placement, recipient.institution])}
          </span>
        </>
      ),
    },
    { key: "year", header: "Year", sortable: true, phone: "key", cell: (r) => r.year },
    {
      key: "category",
      header: "Category",
      drop: 2,
      cell: (recipient) => recipient.category || "–",
    },
    {
      key: "placement",
      header: "Placement",
      sortable: true,
      drop: 1,
      cell: (recipient) => recipient.placement || "–",
    },
    {
      key: "institution",
      header: "Institution",
      sortable: true,
      drop: 1,
      cell: (recipient) => (
        <>
          {spaceSlashes(recipient.institution) || "–"}
          {recipient.mentor ? (
            <span className="sub">Mentor: {spaceSlashes(recipient.mentor)}</span>
          ) : null}
        </>
      ),
    },
  ];

  return (
    <AdminPage
      title={award.name}
      crumbs={[{ label: "Awards", href: "/admin/awards" }]}
      badges={
        <>
          {award.forStudents ? <Pill tone="info">Student Award</Pill> : null}
          <Pill tone="muted">{plural(list.all, "recipient")}</Pill>
        </>
      }
      actions={
        <>
          <ButtonLink to={`/awards/${award.slug}`} variant="secondary">
            Public Page
          </ButtonLink>
          <PanelButton panel={edit}>Edit Award</PanelButton>
          <ButtonLink to={`${base}/recipients/new`} variant={edit.open ? undefined : "primary"}>
            Add Recipient
          </ButtonLink>
        </>
      }
    >
      <FormStatus status={status} />

      <AddPanel open={edit.open} title="Edit Award" id="edit-award">
        <AdminForm
          intent="award-update"
          submit="Save Award"
          busy="Saving..."
          onCancel={edit.hide}
          errors={errors}
          post={actionData}
        >
          <AwardFields award={award} errors={errors} student />
        </AdminForm>
      </AddPanel>

      <Stack as="section" gap={4} aria-labelledby="recipients-heading">
        <Title as="h2" size={4} id="recipients-heading">
          Recipients
        </Title>
        <AdminList
          base={base}
          spec={specFor(years)}
          view={list}
          columns={columns}
          caption="Recipients"
          noun="recipients"
          searchLabel="Search Recipients"
          rowName={(recipient) => recipient.personName}
          rowAction={(recipient) => (
            <ButtonLink to={`${base}/recipients/${recipient.id}`} size="sm">
              Edit<span className="cap-sr-only"> {recipient.personName}</span>
            </ButtonLink>
          )}
          empty={<Empty kind="nothing-yet" title="No recipients yet." />}
        />
      </Stack>

      <DangerSection title="Remove This Award">
        <Text size="small" tone="muted">
          Removing {award.name} also removes its {plural(list.all, "recipient")}. It cannot be
          undone.
        </Text>
        <div>
          <ConfirmForm
            intent="remove"
            fields={{}}
            variant="default"
            confirm={{
              title: `Remove ${award.name}?`,
              body: [
                `The award and its ${plural(list.all, "recipient")} are deleted, and its public page goes away. This cannot be undone.`,
              ],
              action: "Remove Award",
            }}
          >
            Remove Award
          </ConfirmForm>
        </div>
      </DangerSection>
    </AdminPage>
  );
}
