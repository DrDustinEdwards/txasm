import { Stack } from "capsomer/react/stack";
import { Text } from "capsomer/react/text";
import { Empty } from "capsomer/react/empty";
import { Banner } from "capsomer/react/banner";
import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { ButtonLink, Link } from "capsomer/react/link";
import { Check, TextField } from "capsomer/react/field";
import { Pill } from "capsomer/react/status";
import { NativeSelect } from "capsomer/react/select-native";
import { RichText } from "capsomer/react/trusted-html";
import { useState } from "react";
import { useActionData } from "react-router";
import { ReviewerForms } from "~/components/reviewer-forms";
import { ReviewProgress } from "~/components/review-progress";
import { reviewProgress } from "~/lib/review-progress";
import { AdminList, type AdminListColumn } from "~/components/admin-list";
import { PageMenu } from "~/components/page-menu";
import { queryList, type ListSpec } from "capsomer/behavior/admin-list";
import {
  ABSTRACT_STATUS_LABELS,
  type AbstractStatus,
  DEFAULT_REVIEWERS_PER_ABSTRACT,
  MAX_REVIEWERS,
} from "~/lib/vocab";
import { AdminAction } from "~/components/admin-action";
import { isSettled } from "~/lib/decision-words";
import { ReminderPanel } from "~/components/reminder-panel";
import { remindOpenWork } from "~/lib/outreach.server";
import { env } from "cloudflare:workers";
import { AdminForm } from "~/components/admin-form";
import { AdminPage } from "~/components/admin-page";
import { AddPanel, FormSection, PanelButton, useAddPanel } from "~/components/form-layout";
import type { Route } from "./+types/admin.editions.$editionId.review";
import { pageTitle } from "~/lib/site-meta";
import { htmlToText, plural } from "@drdustinedwards/site-helpers/text";
import { formError } from "~/lib/form.server";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { requireChair, requireChairForm } from "~/lib/auth.server";
import { ConflictOfInterestError, getDataAccess, submissionWindow } from "~/lib/data-access";
import type { OpenWork } from "~/lib/data-access/reminders";
import "capsomer/disclosure.css";
import "capsomer/pagination.css";
import "~/styles/admin-pages.css";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Abstracts"));
}

const PER_PAGE = 30;
type Abstract = Awaited<
  ReturnType<ReturnType<typeof getDataAccess>["abstracts"]["listForEdition"]>
>[number];

/** The table's address: ?q=&show=&sort=&dir=&page=. */
const spec: ListSpec<Abstract> = {
  search: (a) => `${htmlToText(a.title)} ${a.authorNames.join(" ")}`,
  filters: [
    {
      key: "show",
      label: "Show",
      options: [
        { value: "all", label: "All Abstracts", test: () => true },
        {
          value: "none",
          label: "No Reviewer Yet",
          // A decided abstract no longer waits for a reviewer; the home's count leaves it out the same way.
          test: (a) => a.assignmentCount === 0 && !isSettled(a.status),
        },
        {
          value: "waiting",
          label: "Reviews Still Due",
          test: (a) => a.assignmentCount > a.reviewCount,
        },
      ],
    },
  ],
  sorts: {
    title: (a) => htmlToText(a.title),
    status: (a) => a.status,
    reviewers: (a) => a.assignmentCount,
    reviews: (a) => a.reviewCount,
  },
  sort: { key: "title", dir: "asc" },
  perPage: PER_PAGE,
};

// The reminder panel shows how much each person has left, not which abstracts.
const counted = (work: OpenWork[]) =>
  work.map((p) => ({ userId: p.userId, name: p.name, email: p.email, open: p.open.length }));

export async function loader({ request, context, params }: Route.LoaderArgs) {
  const { actor } = await requireChair(request, params.editionId);
  const { env } = context.get(cloudflareContext);
  const da = getDataAccess(env);
  // Eight independent reads, side by side: one after another, each was a trip to the database the page waited on.
  const [edition, abstracts, reviewers, assignments, owing, lastRun, drafts, draftsLastRun] =
    await Promise.all([
      da.editions.getById(actor, params.editionId),
      da.abstracts.listForEdition(actor, params.editionId),
      da.roles.listReviewersForEdition(actor, params.editionId),
      da.reviews.listAssignmentsForEdition(actor, params.editionId),
      da.reminders.openWork(actor, params.editionId, "reviewer"),
      da.emailLog.lastRun(actor, params.editionId, "reviewer_reminder"),
      da.reminders.openDrafts(actor, params.editionId),
      da.emailLog.lastRun(actor, params.editionId, "draft_reminder"),
    ]);

  const { matching: _matching, ...list } = queryList(abstracts, new URL(request.url), spec);
  const rows = list.rows;
  const shownIds = new Set(rows.map((a) => a.id));
  return {
    edition,
    reviewers,
    assignments: assignments.filter((a) => shownIds.has(a.abstractId)),
    list,
    owing: counted(owing),
    lastRun,
    // Null outside the submission window, when drafts cannot be finished and nobody is reminded.
    drafts:
      submissionWindow(edition) === "open"
        ? { people: counted(drafts), lastRun: draftsLastRun }
        : null,
    // Over every assignment the chair may see, not only the ones in the table's current page or filter.
    progress: reviewProgress(assignments),
  };
}

export async function action({ request, params }: Route.ActionArgs) {
  const { actor, da, form, intent } = await requireChairForm(request, params.editionId);
  const abstractId = String(form.get("abstractId") ?? "");

  try {
    if (intent === "remind" || intent === "remind-drafts") {
      const edition = await da.editions.getById(actor, params.editionId);
      const sent = await remindOpenWork(
        env,
        da,
        actor,
        edition,
        intent === "remind" ? "reviewer" : "author",
        String(form.get("note") ?? ""),
      );
      return { ok: sent.summary };
    }
    if (intent === "auto") {
      const most = String(form.get("most") ?? "").trim();
      const result = await da.reviewAssign.auto(actor, params.editionId, {
        perAbstract: Number(form.get("perAbstract")),
        most: most ? Number(most) : undefined,
        sameSchool: form.has("sameSchool"),
      });
      return {
        ok: [
          `${plural(result.assigned, "assignment")} made.`,
          result.short > 0
            ? `${plural(result.short, "abstract")} still short: not enough reviewers are free.`
            : "",
          result.own > 0
            ? `${plural(result.own, "abstract")} of yours or your students left for another chair.`
            : "",
        ]
          .filter(Boolean)
          .join(" "),
      };
    }
    if (intent === "unassign") {
      const assignmentId = String(form.get("assignmentId") ?? "");
      if (assignmentId) await da.reviews.unassign(actor, { assignmentId });
      return { ok: "Reviewer removed." };
    }

    if (intent === "assign-many") {
      const reviewerId = String(form.get("reviewerId") ?? "");
      const abstractIds = form.getAll("abstractId").map(String);
      if (!reviewerId) return { error: "Choose a reviewer." };
      if (abstractIds.length === 0) return { error: "Select at least one abstract." };
      const bulk = await da.chairTools.assignMany(actor, {
        editionId: params.editionId,
        abstractIds,
        reviewerId,
      });
      return { bulk };
    }

    if (intent === "assign") {
      const reviewerId = String(form.get("reviewerId") ?? "");
      if (!reviewerId) {
        return { error: "Choose a reviewer.", abstractId };
      }
      // Skip a duplicate before it reaches the unique constraint.
      const current = await da.reviews.listAssignmentsForEdition(actor, params.editionId);
      const already = current.some(
        (a) => a.abstractId === abstractId && a.reviewerId === reviewerId,
      );
      if (already) {
        return {
          error: "That reviewer is already assigned to this abstract.",
          abstractId,
        };
      }
      await da.reviews.assignReviewer(actor, {
        editionId: params.editionId,
        abstractId,
        reviewerId,
      });
      return { ok: "Reviewer assigned." };
    }
  } catch (error) {
    if (error instanceof ConflictOfInterestError) {
      return {
        error: `Cannot assign: ${error.message}.`,
        abstractId,
      };
    }
    // A refusal of a whole-list action has no row to show under, so it is the page's message.
    return formError(error, abstractId ? { abstractId } : undefined);
  }

  return { error: "Unknown action." };
}

export default function AssignReviewers({ loaderData }: Route.ComponentProps) {
  const { edition, list, reviewers, assignments, owing, lastRun, drafts } = loaderData;
  const actionData = useActionData<typeof action>();
  const rowError = actionData && "error" in actionData ? actionData : null;
  const status = useActionStatus(
    rowError && "abstractId" in rowError && rowError.abstractId ? null : actionData,
  );
  const bulk = actionData && "bulk" in actionData ? actionData.bulk : null;
  const [open, setOpen] = useState<ReadonlySet<string>>(
    new Set(
      rowError && "abstractId" in rowError && rowError.abstractId ? [rowError.abstractId] : [],
    ),
  );
  const base = `/admin/editions/${edition.id}/review`;
  const assign = useAddPanel(actionData, "auto");
  const titleOf = (id: string) =>
    htmlToText(list.rows.find((a) => a.id === id)?.title ?? "") || "Untitled";
  // A withdrawn abstract has no reviewers to assign; a chair's own abstract is assigned by another chair or an admin.
  const locked = (a: Abstract) => a.own || a.status === "withdrawn";

  const byAbstract = new Map<string, typeof assignments>();
  for (const a of assignments) {
    const here = byAbstract.get(a.abstractId) ?? [];
    here.push(a);
    byAbstract.set(a.abstractId, here);
  }
  const toggle = (id: string) =>
    setOpen((now) => {
      const next = new Set(now);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  const columns: AdminListColumn<Abstract>[] = [
    {
      key: "title",
      header: "Abstract",
      sortable: true,
      cell: (a) => (
        <>
          <Link to={`${base}/${a.id}`}>
            <RichText as="span" html={a.title} fallback="Untitled" />
          </Link>
          <span className="sub">
            {a.authorNames.length > 0 ? a.authorNames.join(", ") : "No authors listed"}
          </span>
        </>
      ),
    },
    {
      key: "reviewers",
      header: "Reviewers",
      sortable: true,
      drop: 1,
      cell: (a) => {
        const names = (byAbstract.get(a.id) ?? []).map((r) => r.reviewerName || r.reviewerEmail);
        if (names.length > 0) return names.join(", ");
        return isSettled(a.status) ? "–" : <Pill tone="warn">No Reviewer</Pill>;
      },
    },
    {
      key: "reviews",
      header: "Reviews In",
      sortable: true,
      num: true,
      drop: 2,
      cell: (a) => (a.assignmentCount === 0 ? "–" : `${a.reviewCount} of ${a.assignmentCount}`),
    },
    {
      key: "status",
      header: "Status",
      sortable: true,
      phone: "status",
      cell: (a) =>
        a.own ? (
          <Pill tone="warn">Your Own</Pill>
        ) : (
          <Pill tone="muted">{ABSTRACT_STATUS_LABELS[a.status as AbstractStatus] ?? a.status}</Pill>
        ),
    },
  ];

  return (
    <AdminPage
      title="Abstracts"
      edition={edition}
      actions={
        <>
          <PanelButton panel={assign} primary disabled={reviewers.length === 0}>
            Assign Automatically
          </PanelButton>
          <ButtonLink to={`/admin/editions/${edition.id}/review/new`}>Add Abstract</ButtonLink>
          <PageMenu
            items={[
              {
                label: "Download Spreadsheet",
                href: `/admin/editions/${edition.id}/abstracts/export`,
              },
            ]}
          />
        </>
      }
    >
      <FormStatus status={status} />

      {reviewers.length === 0 && (list.counts.show?.none ?? 0) > 0 ? (
        <Banner tone="info">
          No reviewers on this meeting yet.{" "}
          <AdminAction to={`/admin/editions/${edition.id}/roles`}>Add Reviewers First</AdminAction>
        </Banner>
      ) : null}

      <AddPanel open={assign.open} title="Assign Automatically" id="assign-automatically">
        <AdminForm
          intent="auto"
          submit="Assign Automatically"
          busy="Assigning..."
          onCancel={assign.hide}
          post={actionData}
        >
          <FormSection help="Brings each abstract without a decision up to this many reviewers and spreads the work evenly. Authors, mentors, and reviewers who declared a conflict are left out. Reviewers already assigned stay.">
            <TextField
              id="perAbstract"
              name="perAbstract"
              label="Reviewers for Each Abstract"
              type="number"
              inputMode="numeric"
              min={1}
              max={MAX_REVIEWERS}
              defaultValue={DEFAULT_REVIEWERS_PER_ABSTRACT}
              size={4}
            />
            <TextField
              id="most"
              name="most"
              label="Most Abstracts for One Reviewer (Optional)"
              type="number"
              inputMode="numeric"
              min={1}
              size={4}
            />
            <Check name="sameSchool" label="Allow Reviewers From the Presenter's Institution" />
          </FormSection>
        </AdminForm>
      </AddPanel>

      {loaderData.progress ? <ReviewProgress progress={loaderData.progress} /> : null}

      {bulk ? (
        <Banner
          tone="info"
          title={`Assigned ${plural(bulk.assigned, "abstract")}.${bulk.skipped.length > 0 ? ` Skipped ${bulk.skipped.length}:` : ""}`}
          body={
            bulk.skipped.length > 0 ? (
              <ul>
                {bulk.skipped.map((item) => (
                  <li key={item.abstractId}>
                    {titleOf(item.abstractId)}. {item.reason}
                  </li>
                ))}
              </ul>
            ) : undefined
          }
        />
      ) : null}

      <AdminList
        base={base}
        spec={spec}
        view={list}
        columns={columns}
        caption="Abstracts"
        noun="abstracts"
        searchLabel="Search Abstracts"
        rowName={(a) => htmlToText(a.title) || "Untitled"}
        selectable={(a) => !locked(a)}
        rowAction={(a) =>
          locked(a) ? null : (
            <button
              type="button"
              className="cap-btn"
              data-size="sm"
              aria-expanded={open.has(a.id)}
              onClick={() => toggle(a.id)}
            >
              {(byAbstract.get(a.id) ?? []).length === 0 ? "Assign" : "Change"}
              <span className="cap-sr-only"> reviewers for {htmlToText(a.title)}</span>
            </button>
          )
        }
        rowDetail={(a) =>
          open.has(a.id) && !locked(a) ? (
            <Stack gap={2}>
              {rowError && "abstractId" in rowError && rowError.abstractId === a.id ? (
                <Text size="small" role="alert" tone="crit">
                  {rowError.error}
                </Text>
              ) : null}
              <ReviewerForms
                editionId={edition.id}
                abstract={a}
                assigned={byAbstract.get(a.id) ?? []}
                reviewers={reviewers}
              />
            </Stack>
          ) : null
        }
        empty={
          <Empty
            kind="nothing-yet"
            title="No abstracts have been submitted yet."
            action={
              <AdminAction to={`/admin/editions/${edition.id}`} button>
                Check the Submission Dates
              </AdminAction>
            }
          />
        }
        bulk={{
          id: "bulk-assign",
          action: base,
          idField: "abstractId",
          choice: (
            <NativeSelect
              name="reviewerId"
              form="bulk-assign"
              size="sm"
              aria-label="Reviewer for the Selected Abstracts"
              required
              defaultValue=""
              options={[
                { value: "", label: "Choose a Reviewer", disabled: true },
                ...reviewers.map((r) => ({
                  value: r.userId,
                  label: r.name ? `${r.name} (${r.email})` : r.email,
                })),
              ]}
            />
          ),
          actions: [{ id: "assign-many", label: "Assign", submit: true }],
        }}
      />

      {assignments.length > 0 || owing.length > 0 ? (
        <ReminderPanel noun="reviewers" people={owing} lastRun={lastRun} />
      ) : null}
      {drafts ? (
        <ReminderPanel noun="authors" people={drafts.people} lastRun={drafts.lastRun} />
      ) : null}
    </AdminPage>
  );
}
