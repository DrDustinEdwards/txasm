import { Text } from "capsomer/react/text";
import { Empty } from "capsomer/react/empty";
import { Banner } from "capsomer/react/banner";
import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { Pagination, pageEnvelope, parsePage } from "capsomer/react/pagination";
import { ButtonLink, routerRenderLink } from "capsomer/react/link";
import { Form, useActionData, useNavigation } from "react-router";
import { reviewerLabel } from "~/components/reviewer-forms";
import { AssignRow } from "~/components/assign-row";
import { AdminAction } from "~/components/admin-action";
import { ReminderPanel } from "~/components/reminder-panel";
import { remindOpenWork } from "~/lib/outreach.server";
import { env } from "cloudflare:workers";
import { AdminPage } from "~/components/admin-page";
import { findHref, PageFind, useTicked } from "~/components/page-find";
import type { Route } from "./+types/admin.editions.$editionId.review";
import { pageTitle } from "~/lib/site-meta";
import { htmlToText } from "@drdustinedwards/site-helpers/text";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { requireChair, requireChairForm } from "~/lib/auth.server";
import {
  ConflictOfInterestError,
  NotFoundError,
  ValidationError,
  getDataAccess,
} from "~/lib/data-access";
import "capsomer/disclosure.css";
import "capsomer/pagination.css";
import "~/styles/admin-pages.css";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Reviewers"));
}

const PER_PAGE = 30;
const SHOWS = ["all", "none", "waiting"] as const;

export async function loader({ request, context, params }: Route.LoaderArgs) {
  const { actor } = await requireChair(request, params.editionId);
  const { env } = context.get(cloudflareContext);
  const da = getDataAccess(env);
  const edition = await da.editions.getById(actor, params.editionId);
  const abstracts = await da.abstracts.listForEdition(actor, params.editionId);
  const reviewers = await da.roles.listReviewersForEdition(actor, params.editionId);
  const assignments = await da.reviews.listAssignmentsForEdition(actor, params.editionId);
  const [owing, lastRun] = await Promise.all([
    da.reminders.openWork(actor, params.editionId, "reviewer"),
    da.emailLog.lastRun(actor, params.editionId, "reviewer_reminder"),
  ]);

  const url = new URL(request.url);
  const q = (url.searchParams.get("q") ?? "").trim().slice(0, 80);
  const show = SHOWS.find((known) => known === url.searchParams.get("show")) ?? "all";
  const counts = {
    all: abstracts.length,
    none: abstracts.filter((a) => a.assignmentCount === 0 && a.status !== "withdrawn").length,
    waiting: abstracts.filter((a) => a.assignmentCount > a.reviewCount).length,
  };
  const needle = q.toLowerCase();
  const matching = abstracts.filter((a) => {
    if (show === "none" && (a.assignmentCount > 0 || a.status === "withdrawn")) return false;
    if (show === "waiting" && a.assignmentCount <= a.reviewCount) return false;
    return (
      !needle || `${htmlToText(a.title)} ${a.authorNames.join(" ")}`.toLowerCase().includes(needle)
    );
  });
  const env2 = pageEnvelope(parsePage(url.searchParams.get("page")), PER_PAGE, matching.length);
  const rows = matching.slice(env2.offset, env2.offset + PER_PAGE);
  const shownIds = new Set(rows.map((a) => a.id));
  return {
    edition,
    rows,
    reviewers,
    assignments: assignments.filter((a) => shownIds.has(a.abstractId)),
    q,
    show,
    counts,
    page: env2.page,
    pageCount: env2.pageCount,
    total: matching.length,
    owing: owing.map((p) => ({
      userId: p.userId,
      name: p.name,
      email: p.email,
      open: p.open.length,
    })),
    lastRun,
    assignedTotal: assignments.length,
    submittedTotal: assignments.filter((a) => a.reviewSubmitted).length,
  };
}

export async function action({ request, params }: Route.ActionArgs) {
  const { actor, da, form, intent } = await requireChairForm(request, params.editionId);
  const abstractId = String(form.get("abstractId") ?? "");

  try {
    if (intent === "remind") {
      const edition = await da.editions.getById(actor, params.editionId);
      const sent = await remindOpenWork(
        env,
        da,
        actor,
        edition,
        "reviewer",
        String(form.get("note") ?? ""),
      );
      return { ok: sent.summary };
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
    if (error instanceof ValidationError || error instanceof NotFoundError) {
      return { error: error.message, abstractId };
    }
    throw error;
  }

  return { error: "Unknown action." };
}

const SHOW_LABELS: Record<(typeof SHOWS)[number], string> = {
  all: "All abstracts",
  none: "No reviewer yet",
  waiting: "Reviews still due",
};

export default function AssignReviewers({ loaderData }: Route.ComponentProps) {
  const {
    edition,
    rows,
    reviewers,
    assignments,
    q,
    show,
    counts,
    page,
    pageCount,
    total,
    owing,
    lastRun,
  } = loaderData;
  const actionData = useActionData<typeof action>();
  const navigation = useNavigation();
  const busy = navigation.state === "submitting";
  const rowError = actionData && "error" in actionData ? actionData : null;
  const status = useActionStatus(rowError && "abstractId" in rowError ? null : actionData);
  const bulk = actionData && "bulk" in actionData ? actionData.bulk : null;
  const { picked, setPicked, toggle } = useTicked();
  const base = `/admin/editions/${edition.id}/review`;
  const titleOf = (id: string) =>
    htmlToText(rows.find((a) => a.id === id)?.title ?? "") || "Untitled";
  // A withdrawn abstract has no reviewers to assign; a chair's own abstract is assigned by another chair or an admin.
  const assignable = rows.filter((a) => !a.own && a.status !== "withdrawn");
  const pickedHere = assignable.filter((a) => picked.has(a.id)).length;

  const byAbstract = new Map<string, Route.ComponentProps["loaderData"]["assignments"]>();
  for (const a of assignments) {
    const list = byAbstract.get(a.abstractId) ?? [];
    list.push(a);
    byAbstract.set(a.abstractId, list);
  }
  const hrefFor = findHref(base, q, show);

  return (
    <AdminPage
      title="Reviewers"
      edition={edition}
      actions={
        <ButtonLink to={`/admin/editions/${edition.id}/abstracts/export`} size="sm" reloadDocument>
          Download spreadsheet
        </ButtonLink>
      }
    >
      <FormStatus status={status} />

      {assignments.length > 0 || owing.length > 0 ? (
        <ReminderPanel noun="reviewers" people={owing} lastRun={lastRun} />
      ) : null}

      {reviewers.length === 0 ? (
        <Banner tone="info">
          No reviewers on this meeting yet.{" "}
          <AdminAction
            to={`/admin/editions/${edition.id}/roles`}
            ownerNote="Ask the site owner to add them."
          >
            Add reviewers first
          </AdminAction>
        </Banner>
      ) : null}

      {counts.all === 0 ? (
        <Empty
          kind="nothing-yet"
          title="No abstracts have been submitted yet."
          action={
            <AdminAction
              to={`/admin/editions/${edition.id}`}
              button
              ownerNote="Ask the site owner to check the submission dates."
            >
              Check the submission dates
            </AdminAction>
          }
        />
      ) : (
        <>
          <Text size="small" tone="muted">
            {loaderData.submittedTotal} of {loaderData.assignedTotal} reviews in.
          </Text>

          <PageFind
            base={base}
            q={q}
            show={show}
            labelFor="Find a title or author"
            placeholder="Find a title or author"
            shows={SHOWS.map((key) => ({ key, label: SHOW_LABELS[key], count: counts[key] }))}
          />

          {bulk ? (
            <Banner
              tone="info"
              title={`Assigned ${bulk.assigned} abstract${bulk.assigned === 1 ? "" : "s"}.${bulk.skipped.length > 0 ? ` Skipped ${bulk.skipped.length}:` : ""}`}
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

          <Form
            method="post"
            id="bulk-assign"
            className="tick-bar cap-cluster"
            aria-label="Give one reviewer the ticked abstracts"
          >
            <input type="hidden" name="intent" value="assign-many" />
            <Text as="span" size="small" role="status">
              {pickedHere} ticked
            </Text>
            <select
              name="reviewerId"
              defaultValue=""
              required
              aria-label="Reviewer for the ticked abstracts"
              className="cap-select method"
            >
              <option value="" disabled>
                Choose a reviewer
              </option>
              {reviewers.map((r) => (
                <option key={r.userId} value={r.userId}>
                  {reviewerLabel(r)}
                </option>
              ))}
            </select>
            <button
              type="submit"
              disabled={busy || pickedHere === 0}
              className="cap-btn"
              data-variant="primary"
              data-size="sm"
            >
              Assign ticked
            </button>
            <button
              type="button"
              className="cap-btn"
              data-variant="link"
              data-size="sm"
              onClick={() =>
                setPicked(
                  pickedHere === assignable.length
                    ? new Set()
                    : new Set(assignable.map((a) => a.id)),
                )
              }
            >
              {pickedHere === assignable.length ? "Clear ticks" : "Tick all on this page"}
            </button>
          </Form>

          {rows.length === 0 ? (
            <Empty kind="no-match" title="No abstract matches." />
          ) : (
            <ul className="divided" aria-label="Abstracts">
              {rows.map((abstract) => {
                const assigned = byAbstract.get(abstract.id) ?? [];
                const names = assigned.map((a) => a.reviewerName || a.reviewerEmail);
                const showError =
                  rowError && "abstractId" in rowError && rowError.abstractId === abstract.id;
                return (
                  <AssignRow
                    key={abstract.id}
                    editionId={edition.id}
                    abstract={abstract}
                    assigned={assigned}
                    names={names}
                    reviewers={reviewers}
                    busy={busy}
                    picked={picked.has(abstract.id)}
                    onPick={() => toggle(abstract.id)}
                    error={showError && rowError ? rowError.error : null}
                  />
                );
              })}
            </ul>
          )}

          <Pagination
            page={page}
            pageCount={pageCount}
            total={total}
            perPage={PER_PAGE}
            noun="abstracts"
            hrefFor={hrefFor}
            label="Abstract pages"
            renderLink={routerRenderLink}
          />
        </>
      )}
    </AdminPage>
  );
}
