import { Stack } from "capsomer/react/stack";
import { Text } from "capsomer/react/text";
import { Field } from "capsomer/react/field";
import { useState } from "react";
import { Form, useActionData, useNavigation } from "react-router";
import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { Banner } from "capsomer/react/banner";
import { Disclosure } from "capsomer/react/disclosure";
import { Empty } from "capsomer/react/empty";
import { ButtonLink, Link, routerRenderLink } from "capsomer/react/link";
import { Pagination, pageEnvelope, pageHref, parsePage } from "capsomer/react/pagination";
import { StaticStatTile, StatTiles } from "capsomer/react/stat-tile";
import { Pill } from "capsomer/react/status";
import { EditionPageHead } from "~/components/edition-page-head";
import { PageFind } from "~/components/page-find";
import type { Route } from "./+types/admin.editions.$editionId.decisions";
import { pageTitle } from "~/lib/site-meta";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { requireChair, requireChairEdition } from "~/lib/auth.server";
import { getDataAccess } from "~/lib/data-access";
import {
  DECISION_OUTCOMES,
  PRESENTATION_TYPES,
  PRESENTATION_TYPE_LABELS,
  type DecisionOutcome,
  type PresentationType,
} from "~/lib/vocab";
import { DATE_TIME } from "~/lib/format";
import { formatDate } from "capsomer/behavior/time";
import { RichTextField } from "capsomer/react/rich-text-field";
import { BODY_TAGS } from "~/lib/richtext";
import { decisionEmail, sendEmail } from "~/lib/email.server";
import { readForm } from "@dustinedwards/site-runtime/body";
import { formError, FORM_LIMIT } from "~/lib/form.server";
import { confirmSubmit } from "capsomer/behavior/confirm-dialog";
import { htmlToText } from "@drdustinedwards/site-helpers/text";
import { RichText } from "capsomer/react/trusted-html";
import "capsomer/toolbar.css";
import "capsomer/rich-text-field.css";
import "capsomer/disclosure.css";
import "capsomer/stat-tile.css";
import "capsomer/pagination.css";
import "~/styles/admin-pages.css";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Decisions"));
}

const PER_PAGE = 20;
const SHOWS = ["all", "undecided", "staged", "released"] as const;

export async function loader({ request, params }: Route.LoaderArgs) {
  const { actor, da, edition } = await requireChairEdition(request, params.editionId);
  const all = await da.decisions.listForEdition(actor, params.editionId);
  const url = new URL(request.url);
  const q = (url.searchParams.get("q") ?? "").trim().slice(0, 80);
  const show = SHOWS.find((known) => known === url.searchParams.get("show")) ?? "all";
  const counts = {
    all: all.length,
    undecided: all.filter((a) => !a.decision).length,
    staged: all.filter((a) => a.decision && !a.decision.released).length,
    released: all.filter((a) => a.decision?.released).length,
  };
  const needle = q.toLowerCase();
  const matching = all.filter((a) => {
    if (show === "undecided" && a.decision) return false;
    if (show === "staged" && !(a.decision && !a.decision.released)) return false;
    if (show === "released" && !a.decision?.released) return false;
    return (
      !needle || `${htmlToText(a.title)} ${a.authorNames.join(" ")}`.toLowerCase().includes(needle)
    );
  });
  const paging = pageEnvelope(parsePage(url.searchParams.get("page")), PER_PAGE, matching.length);
  return {
    edition,
    abstracts: matching.slice(paging.offset, paging.offset + PER_PAGE),
    q,
    show,
    counts,
    page: paging.page,
    pageCount: paging.pageCount,
    total: matching.length,
  };
}

export async function action({ request, context, params }: Route.ActionArgs) {
  const { actor } = await requireChair(request, params.editionId);
  const { env } = context.get(cloudflareContext);
  const da = getDataAccess(env);
  const form = await readForm(request, FORM_LIMIT);
  const intent = String(form.get("intent") ?? "");
  const sendDecision = (payload: Parameters<typeof decisionEmail>[0] & { to: string }) =>
    sendEmail(env, { to: payload.to, ...decisionEmail(payload) });
  const abstractId = String(form.get("abstractId") ?? "");

  try {
    if (intent === "notify") {
      const result = await da.decisions.notifyAuthor(actor, abstractId, sendDecision);
      return {
        ok: result.sent
          ? "The author was emailed the decision."
          : "The author is marked notified in-app. Email goes live at cutover.",
        abstractId,
      };
    }

    if (intent === "accept-many") {
      const type = String(form.get("presentationType") ?? "");
      const abstractIds = form.getAll("abstractId").map(String);
      if (!(PRESENTATION_TYPES as readonly string[]).includes(type)) {
        return { error: "Choose poster or oral." };
      }
      if (abstractIds.length === 0) return { error: "Select at least one abstract." };
      const r = await da.chairTools.acceptMany(actor, {
        editionId: params.editionId,
        abstractIds,
        presentationType: type as PresentationType,
      });
      return {
        ok: `Staged ${r.decided} decision${r.decided === 1 ? "" : "s"}.`,
        skipped: r.skipped,
      };
    }

    if (intent === "release") {
      const r = await da.decisions.releaseDecisions(actor, params.editionId, sendDecision);
      return {
        ok: `Released ${r.released}.${r.failed ? ` ${r.failed} not notified${r.firstError ? ` (${r.firstError})` : ""}.` : ""}`,
      };
    }

    if (intent === "clear") {
      if (abstractId) await da.decisions.clearDecision(actor, abstractId);
      return { ok: "Decision cleared.", abstractId };
    }

    if (intent === "decide") {
      const outcomeRaw = String(form.get("outcome") ?? "");
      if (!(DECISION_OUTCOMES as readonly string[]).includes(outcomeRaw)) {
        return { error: "Choose accept, reject, or revise.", abstractId };
      }
      const presentationRaw = String(form.get("presentationType") ?? "");
      const presentationType: PresentationType | null = (
        PRESENTATION_TYPES as readonly string[]
      ).includes(presentationRaw)
        ? (presentationRaw as PresentationType)
        : null;

      await da.decisions.setDecision(actor, {
        abstractId,
        outcome: outcomeRaw as DecisionOutcome,
        presentationType,
        decisionMessage: String(form.get("decisionMessage") ?? ""),
      });
      return { ok: "Decision staged.", abstractId };
    }
  } catch (error) {
    return formError(error, { abstractId });
  }

  return { error: "Unknown action.", abstractId };
}

const SHOW_LABELS: Record<(typeof SHOWS)[number], string> = {
  all: "All abstracts",
  undecided: "No decision yet",
  staged: "Not released",
  released: "Released",
};

const OUTCOME_ACTION_LABELS: Record<DecisionOutcome, string> = {
  accept: "Accept",
  revise: "Ask for changes",
  reject: "Decline",
};
const OUTCOME_TONES = { accept: "ok", revise: "warn", reject: "muted" } as const;

type AbstractRow = Route.ComponentProps["loaderData"]["abstracts"][number];

export default function Decisions({ loaderData }: Route.ComponentProps) {
  const { edition, abstracts, q, show, counts, page, pageCount, total } = loaderData;
  const actionData = useActionData<typeof action>();
  const status = useActionStatus(actionData);
  const navigation = useNavigation();
  const busy = navigation.state === "submitting";
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const base = `/admin/editions/${edition.id}/decisions`;
  const undecidedHere = abstracts.filter((a) => !a.decision);
  const pickedHere = undecidedHere.filter((a) => picked.has(a.id)).length;
  const stagedLabel = `${counts.staged} staged decision${counts.staged === 1 ? "" : "s"}`;
  const toggle = (id: string) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const hrefFor = (n: number) =>
    pageHref(base, { q: q || undefined, show: show === "all" ? undefined : show }, n);

  return (
    <Stack gap={6}>
      <EditionPageHead
        title="Decisions"
        edition={edition}
        links={[
          { to: `/admin/editions/${edition.id}/review`, label: "Assign reviewers" },
          { to: `/admin/editions/${edition.id}/abstracts/export`, label: "Download spreadsheet" },
        ]}
      />
      <FormStatus status={status} />
      {actionData && "skipped" in actionData && actionData.skipped?.length ? (
        <Banner
          tone="info"
          title="Some abstracts were skipped"
          body={
            <ul>
              {actionData.skipped.map((item) => (
                <li key={item.abstractId}>
                  {htmlToText(abstracts.find((a) => a.id === item.abstractId)?.title ?? "") ||
                    "An abstract"}
                  . {item.reason}
                </li>
              ))}
            </ul>
          }
        />
      ) : null}

      {counts.all === 0 ? (
        <Empty
          kind="nothing-yet"
          title="No abstracts have been submitted yet."
          action={
            <ButtonLink to={`/admin/editions/${edition.id}`}>Check the submission dates</ButtonLink>
          }
        />
      ) : (
        <>
          <div className="tiles-compact">
            <StatTiles label="Decisions so far" layout="grid">
              <StaticStatTile label="Abstracts" figure={counts.all} />
              <StaticStatTile
                label="No decision yet"
                figure={counts.undecided}
                tone={counts.undecided > 0 ? "warn" : "ok"}
              />
              <StaticStatTile label="Not released" figure={counts.staged} />
              <StaticStatTile label="Released" figure={counts.released} />
            </StatTiles>
          </div>

          {counts.staged > 0 ? (
            <Banner
              tone="info"
              actions={
                <Form method="post">
                  <input type="hidden" name="intent" value="release" />
                  <button
                    type="submit"
                    disabled={busy}
                    onClick={(e) =>
                      confirmSubmit(e, {
                        title: `Release ${stagedLabel}?`,
                        action: "Release decisions",
                      })
                    }
                    className="cap-btn"
                    data-variant="primary"
                    data-size="sm"
                  >
                    Release {stagedLabel}
                  </button>
                </Form>
              }
            >
              Authors are not told until you release their decisions.
            </Banner>
          ) : null}

          <PageFind
            base={base}
            q={q}
            show={show}
            labelFor="Find a title or author"
            placeholder="Find a title or author"
            shows={SHOWS.map((key) => ({ key, label: SHOW_LABELS[key], count: counts[key] }))}
          />

          {undecidedHere.length > 0 ? (
            <Form
              method="post"
              id="bulk-decide"
              className="tick-bar cap-cluster"
              aria-label="Accept the ticked abstracts"
            >
              <input type="hidden" name="intent" value="accept-many" />
              <Text as="span" size="small" role="status">
                {pickedHere === 0
                  ? "Tick abstracts to accept several at once"
                  : `${pickedHere} ticked`}
              </Text>
              <select
                name="presentationType"
                defaultValue="poster"
                aria-label="Accept the ticked abstracts as"
                className="cap-select method"
              >
                {PRESENTATION_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {PRESENTATION_TYPE_LABELS[type]}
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
                Accept ticked
              </button>
              <button
                type="button"
                className="cap-btn"
                data-variant="link"
                data-size="sm"
                onClick={() =>
                  setPicked(
                    pickedHere === undecidedHere.length
                      ? new Set()
                      : new Set(undecidedHere.map((a) => a.id)),
                  )
                }
              >
                {pickedHere === undecidedHere.length ? "Clear ticks" : "Tick all on this page"}
              </button>
            </Form>
          ) : null}

          {abstracts.length === 0 ? (
            <Empty kind="no-match" title="No abstract matches." />
          ) : (
            <ul className="divided" aria-label="Abstracts">
              {abstracts.map((abstract) => (
                <DecisionRow
                  key={abstract.id}
                  editionId={edition.id}
                  abstract={abstract}
                  picked={picked.has(abstract.id)}
                  onPick={() => toggle(abstract.id)}
                />
              ))}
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

const OUTCOME_OPTIONS = (["accept", "revise", "reject"] as const).map((value) => ({
  value,
  label: OUTCOME_ACTION_LABELS[value],
}));

function reviewLine(abstract: AbstractRow): string {
  const { accept, revise, reject } = abstract.recommendationSummary;
  if (abstract.reviewCount === 0) return "No reviews in yet";
  const parts = [
    accept ? `${accept} accept` : "",
    revise ? `${revise} changes` : "",
    reject ? `${reject} decline` : "",
  ].filter(Boolean);
  return `${abstract.reviewCount} review${abstract.reviewCount === 1 ? "" : "s"}: ${parts.join(", ")}`;
}

function DecisionRow({
  editionId,
  abstract,
  picked,
  onPick,
}: {
  editionId: string;
  abstract: AbstractRow;
  picked: boolean;
  onPick: () => void;
}) {
  const navigation = useNavigation();
  const busy = navigation.state === "submitting";
  const decision = abstract.decision;
  const [outcome, setOutcome] = useState<DecisionOutcome>(
    (decision?.outcome as DecisionOutcome) ?? "accept",
  );
  const type = decision?.presentationType
    ? (PRESENTATION_TYPE_LABELS[decision.presentationType as PresentationType] ??
      decision.presentationType)
    : null;

  return (
    <li className="row-pad">
      <div className="pick-row">
        {decision ? (
          <span aria-hidden="true" className="pick-spacer" />
        ) : (
          <label className="cap-check">
            <input
              type="checkbox"
              name="abstractId"
              value={abstract.id}
              form="bulk-decide"
              checked={picked}
              onChange={onPick}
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
          <Text as="span" size="small" tone="muted">
            {reviewLine(abstract)}
            {abstract.reviewCount > 0 ? (
              <>
                {" \u00b7 "}
                <Link to={`/admin/editions/${editionId}/review/${abstract.id}`}>Read reviews</Link>
              </>
            ) : null}
          </Text>
        </Stack>
        <div className="pick-more cap-cluster">
          {decision ? (
            <>
              <Pill tone={OUTCOME_TONES[decision.outcome as DecisionOutcome] ?? "muted"}>
                {OUTCOME_ACTION_LABELS[decision.outcome as DecisionOutcome] ?? decision.outcome}
                {type ? `, ${type.toLowerCase()}` : ""}
              </Pill>
              <Pill tone={decision.released ? "ok" : "warn"}>
                {decision.released ? "Released" : "Not released"}
              </Pill>
              {decision.released ? (
                <Text as="span" size="small" tone="muted">
                  {decision.notifyState === "emailed"
                    ? "Author emailed"
                    : decision.notifyState === "in_app"
                      ? "Author notified in the app"
                      : "Author not told yet"}
                </Text>
              ) : null}
            </>
          ) : (
            <Pill tone="muted">No decision</Pill>
          )}
          <Disclosure summary={decision ? "Change decision" : "Decide"} size="sm" marker="triangle">
            <Stack gap={4}>
              <Form method="post">
                <Stack gap={4}>
                  <input type="hidden" name="intent" value="decide" />
                  <input type="hidden" name="abstractId" value={abstract.id} />
                  <div className="cap-grid" data-cols="2">
                    <Stack as="fieldset" gap={2}>
                      <legend className="cap-field-label">Outcome</legend>
                      <div className="cap-cluster">
                        {OUTCOME_OPTIONS.map((option) => (
                          <label key={option.value} className="cap-check">
                            <input
                              type="radio"
                              name="outcome"
                              value={option.value}
                              required
                              checked={outcome === option.value}
                              onChange={() => setOutcome(option.value)}
                            />
                            {option.label}
                          </label>
                        ))}
                      </div>
                    </Stack>
                    {outcome === "accept" ? (
                      <Field label="Presentation type" id={`presentation-${abstract.id}`}>
                        <select
                          name="presentationType"
                          required
                          defaultValue={decision?.presentationType ?? "oral"}
                          className="cap-select"
                        >
                          {PRESENTATION_TYPES.map((t) => (
                            <option key={t} value={t}>
                              {PRESENTATION_TYPE_LABELS[t]}
                            </option>
                          ))}
                        </select>
                      </Field>
                    ) : null}
                  </div>
                  <RichTextField
                    name="decisionMessage"
                    label="Message to the author"
                    tags={BODY_TAGS}
                    lines="multi"
                    initialHTML={decision?.decisionMessage ?? ""}
                  />
                  <div className="cap-cluster">
                    <button
                      type="submit"
                      disabled={busy}
                      className="cap-btn"
                      data-variant="primary"
                      data-size="sm"
                    >
                      {decision ? "Update decision" : "Save decision"}
                    </button>
                  </div>
                </Stack>
              </Form>
              {decision ? (
                <div className="cap-cluster">
                  <Text as="span" size="small" tone="muted">
                    Recorded {formatDate(decision.decidedAt, DATE_TIME)}.
                  </Text>
                  {decision.released ? (
                    <Form method="post">
                      <input type="hidden" name="intent" value="notify" />
                      <input type="hidden" name="abstractId" value={abstract.id} />
                      <button type="submit" disabled={busy} className="cap-btn" data-size="sm">
                        Notify author again
                      </button>
                    </Form>
                  ) : null}
                  <Form method="post">
                    <input type="hidden" name="intent" value="clear" />
                    <input type="hidden" name="abstractId" value={abstract.id} />
                    <button
                      type="submit"
                      disabled={busy}
                      onClick={(e) =>
                        confirmSubmit(e, {
                          title: "Clear this decision?",
                          action: "Clear decision",
                        })
                      }
                      className="cap-btn"
                      data-variant="link"
                      data-size="sm"
                    >
                      Clear decision
                    </button>
                  </Form>
                </div>
              ) : null}
            </Stack>
          </Disclosure>
        </div>
      </div>
    </li>
  );
}
