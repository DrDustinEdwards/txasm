import { Stack } from "capsomer/react/stack";
import { Field } from "capsomer/react/field";
import { Form, useActionData, useNavigation } from "react-router";
import { Banner } from "capsomer/react/banner";
import { Link } from "capsomer/react/link";
import { EditionPageHead } from "~/components/edition-page-head";
import type { Route } from "./+types/admin.editions.$editionId.review";
import { pageTitle } from "~/lib/site-meta";
import { htmlToText, titleCase } from "@drdustinedwards/site-helpers/text";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { requireChair } from "~/lib/auth.server";
import {
  ConflictOfInterestError,
  NotFoundError,
  ValidationError,
  getDataAccess,
} from "~/lib/data-access";
import { readForm } from "@dustinedwards/site-runtime/body";
import { FORM_LIMIT } from "~/lib/form.server";
import { RichText } from "capsomer/react/trusted-html";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Assign reviewers"));
}

export async function loader({ request, context, params }: Route.LoaderArgs) {
  const { actor } = await requireChair(request, params.editionId);
  const { env } = context.get(cloudflareContext);
  const da = getDataAccess(env);
  const edition = await da.editions.getById(actor, params.editionId);
  const abstracts = await da.abstracts.listForEdition(actor, params.editionId);
  const reviewers = await da.roles.listReviewersForEdition(actor, params.editionId);
  const assignments = await da.reviews.listAssignmentsForEdition(actor, params.editionId);

  return { edition, abstracts, reviewers, assignments };
}

export async function action({ request, context, params }: Route.ActionArgs) {
  const { actor } = await requireChair(request, params.editionId);
  const da = getDataAccess(context.get(cloudflareContext).env);
  const form = await readForm(request, FORM_LIMIT);
  const intent = String(form.get("intent") ?? "");
  const abstractId = String(form.get("abstractId") ?? "");

  try {
    if (intent === "unassign") {
      const assignmentId = String(form.get("assignmentId") ?? "");
      if (assignmentId) await da.reviews.unassign(actor, { assignmentId });
      return { ok: true };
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
      return { ok: true };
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

export default function AssignReviewers({ loaderData }: Route.ComponentProps) {
  const { edition, abstracts, reviewers, assignments } = loaderData;
  const actionData = useActionData<typeof action>();
  const navigation = useNavigation();
  const submitting = navigation.state === "submitting";
  const rowError = actionData && "error" in actionData ? actionData : null;
  const bulk = actionData && "bulk" in actionData ? actionData.bulk : null;
  const titleOf = (id: string) =>
    htmlToText(abstracts.find((a) => a.id === id)?.title ?? "") || "Untitled";

  const byAbstract = new Map<string, typeof assignments>();
  for (const a of assignments) {
    const list = byAbstract.get(a.abstractId) ?? [];
    list.push(a);
    byAbstract.set(a.abstractId, list);
  }

  return (
    <Stack gap={6}>
      <EditionPageHead
        title="Assign reviewers"
        edition={edition}
        links={[
          { to: `/admin/editions/${edition.id}/roles`, label: "Chairs and reviewers" },
          { to: `/admin/editions/${edition.id}/abstracts/export`, label: "Download spreadsheet" },
        ]}
      />

      {reviewers.length === 0 ? (
        <Banner tone="info">
          No reviewers on this meeting yet. Add reviewers first under Chairs and reviewers.
        </Banner>
      ) : null}

      {abstracts.length === 0 ? (
        <p>No submitted abstracts yet.</p>
      ) : (
        <Stack as="ul">
          <li>
            <Form
              method="post"
              id="bulk-assign"
              className="cap-cluster"
              data-align="end"
              aria-label="Assign one reviewer to the selected abstracts"
            >
              <input type="hidden" name="intent" value="assign-many" />
              <Field label="Assign to the selected abstracts" id="bulk-reviewer">
                <select name="reviewerId" defaultValue="" required className="cap-select">
                  <option value="" disabled>
                    Choose a reviewer
                  </option>
                  {reviewers.map((r) => (
                    <option key={r.userId} value={r.userId}>
                      {r.name ? `${r.name} (${r.email})` : r.email}
                    </option>
                  ))}
                </select>
              </Field>
              <button
                type="submit"
                disabled={submitting}
                className="cap-btn"
                data-variant="primary"
              >
                Assign selected
              </button>
            </Form>
            {rowError && !("abstractId" in rowError) ? (
              <p role="alert" className="cap-alert">
                {rowError.error}
              </p>
            ) : null}
            {bulk ? (
              <div role="status" className="small">
                <p>
                  Assigned {bulk.assigned} abstract{bulk.assigned === 1 ? "" : "s"}.
                  {bulk.skipped.length > 0 ? ` Skipped ${bulk.skipped.length}:` : ""}
                </p>
                {bulk.skipped.length > 0 ? (
                  <ul>
                    {bulk.skipped.map((item) => (
                      <li key={item.abstractId}>
                        {titleOf(item.abstractId)}. {item.reason}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            ) : null}
          </li>
          {abstracts.map((abstract) => {
            const assigned = byAbstract.get(abstract.id) ?? [];
            const assignedIds = new Set(assigned.map((a) => a.reviewerId));
            const available = reviewers.filter((r) => !assignedIds.has(r.userId));
            const showError =
              rowError && "abstractId" in rowError ? rowError.abstractId === abstract.id : false;

            return (
              <li key={abstract.id} className="cap-panel">
                <div className="cap-panel-body cap-stack" data-gap="4">
                  <div className="cap-spread">
                    <label className="cap-check">
                      <input
                        type="checkbox"
                        name="abstractId"
                        value={abstract.id}
                        form="bulk-assign"
                      />
                      <span className="cap-sr-only">Select {htmlToText(abstract.title)}</span>
                    </label>
                    <Stack gap={2}>
                      <h2 className="strong">
                        <RichText
                          as="span"
                          html={abstract.title}
                          fallback={<span className="cap-muted">Untitled</span>}
                        />
                      </h2>
                      <p className="small cap-muted">
                        {abstract.authorNames.length > 0
                          ? abstract.authorNames.join(", ")
                          : "No authors listed"}
                      </p>
                    </Stack>
                    <span className="cap-badge" data-variant="secondary">
                      {titleCase(abstract.status)}
                    </span>
                  </div>

                  {showError && rowError && "error" in rowError ? (
                    <p role="alert" className="cap-alert">
                      {rowError.error}
                    </p>
                  ) : null}

                  <Stack gap={3}>
                    <h3 className="small strong">Reviewers</h3>
                    {assigned.length === 0 ? (
                      <p className="small cap-muted">None assigned yet.</p>
                    ) : (
                      <Stack as="ul" gap={2}>
                        {assigned.map((a) => (
                          <li key={a.assignmentId} className="cap-spread small">
                            <span>
                              {a.reviewerName || a.reviewerEmail}{" "}
                              <span className={a.reviewSubmitted ? "ok-text" : "cap-muted"}>
                                ({a.reviewSubmitted ? "review submitted" : "assigned"})
                              </span>
                            </span>
                            <Form method="post">
                              <input type="hidden" name="intent" value="unassign" />
                              <input type="hidden" name="abstractId" value={abstract.id} />
                              <input type="hidden" name="assignmentId" value={a.assignmentId} />
                              <button
                                type="submit"
                                className="cap-btn"
                                data-variant="link"
                                data-size="sm"
                              >
                                Unassign
                                <span className="cap-sr-only">
                                  {" "}
                                  {a.reviewerName || a.reviewerEmail}
                                </span>
                              </button>
                            </Form>
                          </li>
                        ))}
                      </Stack>
                    )}
                  </Stack>

                  {available.length > 0 ? (
                    <Form method="post" className="cap-cluster" data-align="end">
                      <input type="hidden" name="intent" value="assign" />
                      <input type="hidden" name="abstractId" value={abstract.id} />
                      <Field label="Add a reviewer" id={`reviewer-${abstract.id}`}>
                        <select name="reviewerId" defaultValue="" className="cap-select">
                          <option value="" disabled>
                            Choose a reviewer
                          </option>
                          {available.map((r) => (
                            <option key={r.userId} value={r.userId}>
                              {r.name ? `${r.name} (${r.email})` : r.email}
                            </option>
                          ))}
                        </select>
                      </Field>
                      <button
                        type="submit"
                        disabled={submitting}
                        className="cap-btn"
                        data-variant="primary"
                      >
                        Assign
                      </button>
                    </Form>
                  ) : reviewers.length > 0 ? (
                    <p className="small cap-muted">
                      Every reviewer on this meeting is already assigned.
                    </p>
                  ) : null}

                  <p className="small">
                    <Link
                      to={`/admin/editions/${edition.id}/review/${abstract.id}`}
                      className="strong"
                    >
                      Read reviews ({abstract.reviewCount})
                    </Link>
                  </p>
                </div>
              </li>
            );
          })}
        </Stack>
      )}
    </Stack>
  );
}
