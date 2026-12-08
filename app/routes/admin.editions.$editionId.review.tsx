import { Stack } from "capsomer/react/stack";
import { Text } from "capsomer/react/text";
import { Disclosure } from "capsomer/react/disclosure";
import { Empty } from "capsomer/react/empty";
import { Banner } from "capsomer/react/banner";
import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { Pagination, pageEnvelope, parsePage } from "capsomer/react/pagination";
import { StaticStatTile, StatTiles } from "capsomer/react/stat-tile";
import { Pill } from "capsomer/react/status";
import { Link, routerRenderLink } from "capsomer/react/link";
import { Form, useActionData, useNavigation } from "react-router";
import { AdminAction } from "~/components/admin-action";
import { EditionPageHead } from "~/components/edition-page-head";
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
import { ABSTRACT_STATUS_LABELS, type AbstractStatus } from "~/lib/vocab";
import { RichText } from "capsomer/react/trusted-html";
import "capsomer/disclosure.css";
import "capsomer/stat-tile.css";
import "capsomer/pagination.css";
import "~/styles/admin-pages.css";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Assign reviewers"));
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
    assignedTotal: assignments.length,
    submittedTotal: assignments.filter((a) => a.reviewSubmitted).length,
  };
}

export async function action({ request, params }: Route.ActionArgs) {
  const { actor, da, form, intent } = await requireChairForm(request, params.editionId);
  const abstractId = String(form.get("abstractId") ?? "");

  try {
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

type Row = Route.ComponentProps["loaderData"]["rows"][number];
type Reviewer = Route.ComponentProps["loaderData"]["reviewers"][number];
type Assignment = Route.ComponentProps["loaderData"]["assignments"][number];

const reviewerLabel = (r: Reviewer) => (r.name ? `${r.name} (${r.email})` : r.email);

function ReviewerForms({
  editionId,
  abstract,
  assigned,
  reviewers,
  busy,
}: {
  editionId: string;
  abstract: Row;
  assigned: Assignment[];
  reviewers: Reviewer[];
  busy: boolean;
}) {
  const assignedIds = new Set(assigned.map((a) => a.reviewerId));
  const available = reviewers.filter((r) => !assignedIds.has(r.userId));
  return (
    <Stack gap={3}>
      {assigned.length > 0 ? (
        <ul className="divided" aria-label="Reviewers on this abstract">
          {assigned.map((a) => (
            <li key={a.assignmentId} className="row-pad">
              <div className="cap-spread">
                <span className="cap-cluster">
                  <span>{a.reviewerName || a.reviewerEmail}</span>
                  <Pill tone={a.reviewSubmitted ? "ok" : "muted"}>
                    {a.reviewSubmitted ? "Review in" : "Review due"}
                  </Pill>
                </span>
                <Form method="post">
                  <input type="hidden" name="intent" value="unassign" />
                  <input type="hidden" name="abstractId" value={abstract.id} />
                  <input type="hidden" name="assignmentId" value={a.assignmentId} />
                  <button type="submit" className="cap-btn" data-variant="link" data-size="sm">
                    Remove
                    <span className="cap-sr-only"> {a.reviewerName || a.reviewerEmail}</span>
                  </button>
                </Form>
              </div>
            </li>
          ))}
        </ul>
      ) : null}
      {available.length > 0 ? (
        <Form method="post" className="cap-cluster">
          <input type="hidden" name="intent" value="assign" />
          <input type="hidden" name="abstractId" value={abstract.id} />
          <select
            name="reviewerId"
            defaultValue=""
            aria-label="Add a reviewer"
            className="cap-select method"
          >
            <option value="" disabled>
              Choose a reviewer
            </option>
            {available.map((r) => (
              <option key={r.userId} value={r.userId}>
                {reviewerLabel(r)}
              </option>
            ))}
          </select>
          <button type="submit" disabled={busy} className="cap-btn" data-size="sm">
            Add reviewer
          </button>
        </Form>
      ) : (
        <Text size="small" tone="muted">
          Every reviewer on this meeting is already on this abstract.
        </Text>
      )}
      <Link to={`/admin/editions/${editionId}/review/${abstract.id}`}>
        Read the reviews ({abstract.reviewCount})
      </Link>
    </Stack>
  );
}

export default function AssignReviewers({ loaderData }: Route.ComponentProps) {
  const { edition, rows, reviewers, assignments, q, show, counts, page, pageCount, total } =
    loaderData;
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

  const byAbstract = new Map<string, Assignment[]>();
  for (const a of assignments) {
    const list = byAbstract.get(a.abstractId) ?? [];
    list.push(a);
    byAbstract.set(a.abstractId, list);
  }
  const hrefFor = findHref(base, q, show);

  return (
    <Stack gap={6}>
      <EditionPageHead
        title="Assign reviewers"
        edition={edition}
        links={[
          {
            to: `/admin/editions/${edition.id}/roles`,
            label: "Chairs and reviewers",
            adminOnly: true,
          },
          { to: `/admin/editions/${edition.id}/decisions`, label: "Decisions" },
          { to: `/admin/editions/${edition.id}/abstracts/export`, label: "Download spreadsheet" },
        ]}
      />
      <FormStatus status={status} />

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
          <div className="tiles-compact">
            <StatTiles label="Reviewing so far" layout="grid">
              <StaticStatTile label="Abstracts" figure={counts.all} />
              <StaticStatTile
                label="No reviewer yet"
                figure={counts.none}
                tone={counts.none > 0 ? "warn" : "ok"}
              />
              <StaticStatTile label="Reviewers" figure={reviewers.length} />
              <StaticStatTile
                label="Reviews in"
                figure={loaderData.submittedTotal}
                detail={`of ${loaderData.assignedTotal} assigned`}
              />
            </StatTiles>
          </div>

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
              {pickedHere === 0
                ? "Tick abstracts to give them one reviewer"
                : `${pickedHere} ticked`}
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
                const locked = abstract.own || abstract.status === "withdrawn";
                return (
                  <li key={abstract.id} className="row-pad">
                    <div className="pick-row">
                      {locked ? (
                        <span aria-hidden="true" className="pick-spacer" />
                      ) : (
                        <label className="cap-check">
                          <input
                            type="checkbox"
                            name="abstractId"
                            value={abstract.id}
                            form="bulk-assign"
                            checked={picked.has(abstract.id)}
                            onChange={() => toggle(abstract.id)}
                          />
                          <span className="cap-sr-only">Tick {htmlToText(abstract.title)}</span>
                        </label>
                      )}
                      <Stack gap={1}>
                        <strong>
                          <RichText
                            as="span"
                            html={abstract.title}
                            fallback={<span className="cap-muted">Untitled</span>}
                          />
                        </strong>
                        <Text as="span" size="small" tone="muted">
                          {abstract.authorNames.length > 0
                            ? abstract.authorNames.join(", ")
                            : "No authors listed"}
                        </Text>
                      </Stack>
                      <div className="pick-more cap-cluster">
                        {abstract.status === "withdrawn" ? null : names.length === 0 ? (
                          <Pill tone="warn">No reviewer</Pill>
                        ) : (
                          <Text as="span" size="small">
                            {names.join(", ")}
                          </Text>
                        )}
                        {abstract.own ? <Pill tone="warn">Your own abstract</Pill> : null}
                        {locked ? null : (
                          <Disclosure
                            summary={names.length === 0 ? "Assign" : "Change reviewers"}
                            size="sm"
                            marker="triangle"
                            defaultOpen={Boolean(showError)}
                          >
                            <Stack gap={2}>
                              {showError && rowError ? (
                                <Text size="small" role="alert" tone="crit">
                                  {rowError.error}
                                </Text>
                              ) : null}
                              <ReviewerForms
                                editionId={edition.id}
                                abstract={abstract}
                                assigned={assigned}
                                reviewers={reviewers}
                                busy={busy}
                              />
                            </Stack>
                          </Disclosure>
                        )}
                        <Pill tone="muted">
                          {ABSTRACT_STATUS_LABELS[abstract.status as AbstractStatus] ??
                            abstract.status}
                        </Pill>
                      </div>
                    </div>
                  </li>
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
    </Stack>
  );
}
