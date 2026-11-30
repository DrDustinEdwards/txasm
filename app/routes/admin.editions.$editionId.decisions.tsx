import { Stack } from "capsomer/react/stack";
import { Field } from "capsomer/react/field";
import { useState } from "react";
import { Form, useActionData, useNavigation } from "react-router";
import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { Link } from "capsomer/react/link";
import { EditionPageHead } from "~/components/edition-page-head";
import type { Route } from "./+types/admin.editions.$editionId.decisions";
import { pageTitle } from "~/lib/site-meta";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { requireChair, requireChairEdition } from "~/lib/auth.server";
import { getDataAccess } from "~/lib/data-access";
import {
  ABSTRACT_STATUS_LABELS,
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
import { RichText } from "capsomer/react/trusted-html";
import "capsomer/toolbar.css";
import "capsomer/rich-text-field.css";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Decisions"));
}

export async function loader({ request, params }: Route.LoaderArgs) {
  const { actor, da, edition } = await requireChairEdition(request, params.editionId);
  const abstracts = await da.decisions.listForEdition(actor, params.editionId);
  return { edition, abstracts };
}

export async function action({ request, context, params }: Route.ActionArgs) {
  const { actor } = await requireChair(request, params.editionId);
  const { env } = context.get(cloudflareContext);
  const da = getDataAccess(env);
  const form = await readForm(request, FORM_LIMIT);
  const intent = String(form.get("intent") ?? "");
  const abstractId = String(form.get("abstractId") ?? "");

  try {
    if (intent === "notify") {
      const result = await da.decisions.notifyAuthor(actor, abstractId, (payload) =>
        sendEmail(env, { to: payload.to, ...decisionEmail(payload) }),
      );
      return {
        ok: result.sent
          ? "The author was emailed the decision."
          : "The author is marked notified in-app. Email goes live at cutover.",
        abstractId,
      };
    }

    if (intent === "release") {
      const r = await da.decisions.releaseDecisions(actor, params.editionId, (payload) =>
        sendEmail(env, { to: payload.to, ...decisionEmail(payload) }),
      );
      const failed = r.failed
        ? ` ${r.failed} could not be notified; notify them from their row.`
        : "";
      return {
        ok: `Released ${r.released} decision${r.released === 1 ? "" : "s"}: ${r.emailed} emailed, ${r.inApp} in-app.${failed}`,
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

const OUTCOME_ACTION_LABELS: Record<DecisionOutcome, string> = {
  accept: "Accept",
  revise: "Revise",
  reject: "Reject",
};

function outcomeLabel(value: string) {
  return OUTCOME_ACTION_LABELS[value as DecisionOutcome] ?? value;
}

type AbstractRow = Route.ComponentProps["loaderData"]["abstracts"][number];

export default function Decisions({ loaderData }: Route.ComponentProps) {
  const { edition, abstracts } = loaderData;
  const actionData = useActionData<typeof action>();
  const status = useActionStatus(actionData);
  const navigation = useNavigation();
  const submitting = navigation.state === "submitting";
  const staged = abstracts.filter(
    (a) => a.decision && !a.decision.released && ["submitted", "under_review"].includes(a.status),
  ).length;

  return (
    <Stack gap={6}>
      <EditionPageHead
        title="Decisions"
        edition={edition}
        links={[
          {
            to: `/admin/editions/${edition.id}/review`,
            label: "Assign reviewers",
          },
        ]}
      ></EditionPageHead>

      {staged > 0 ? (
        <Form method="post">
          <input type="hidden" name="intent" value="release" />
          <button
            type="submit"
            disabled={submitting}
            onClick={(e) =>
              confirmSubmit(e, {
                title: `Release ${staged} staged decision${staged === 1 ? "" : "s"} to authors?`,
                action: "Release decisions",
              })
            }
            className="cap-btn"
            data-variant="primary"
          >
            Release {staged} staged decision{staged === 1 ? "" : "s"}
          </button>
        </Form>
      ) : null}

      <FormStatus status={status} />

      {abstracts.length === 0 ? (
        <p>No submitted abstracts yet.</p>
      ) : (
        <Stack as="ul" gap={6}>
          {abstracts.map((abstract) => (
            <DecisionRow key={abstract.id} editionId={edition.id} abstract={abstract} />
          ))}
        </Stack>
      )}
    </Stack>
  );
}

const OUTCOME_OPTIONS = (["accept", "revise", "reject"] as const).map((value) => ({
  value,
  label: OUTCOME_ACTION_LABELS[value],
}));

function DecisionRow({ editionId, abstract }: { editionId: string; abstract: AbstractRow }) {
  const navigation = useNavigation();
  const submitting = navigation.state === "submitting";
  const decision = abstract.decision;
  const [outcome, setOutcome] = useState<DecisionOutcome>(
    (decision?.outcome as DecisionOutcome) ?? "accept",
  );
  const summary = abstract.recommendationSummary;

  return (
    <li className="cap-panel">
      <div className="cap-panel-body cap-stack">
        <div className="cap-spread">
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
            <p className="small cap-muted">
              Status: {ABSTRACT_STATUS_LABELS[abstract.status]} . Reviews: {abstract.reviewCount}{" "}
              (accept {summary.accept} / revise {summary.revise} / reject {summary.reject}) .{" "}
              <Link to={`/admin/editions/${editionId}/review/${abstract.id}`} className="strong">
                Read reviews
              </Link>
            </p>
          </Stack>
          {decision ? (
            <span className="cap-badge" data-variant="secondary">
              {outcomeLabel(decision.outcome)}
              {decision.released ? "" : " . Staged"}
              {decision.presentationType
                ? ` . ${
                    PRESENTATION_TYPE_LABELS[decision.presentationType as PresentationType] ??
                    decision.presentationType
                  }`
                : ""}
            </span>
          ) : null}
        </div>

        {decision ? (
          <p className="small cap-muted">
            Current decision recorded {formatDate(decision.decidedAt, DATE_TIME)}.
          </p>
        ) : null}

        {decision?.released ? (
          <Stack gap={2}>
            <div className="cap-cluster">
              <Form method="post">
                <input type="hidden" name="intent" value="notify" />
                <input type="hidden" name="abstractId" value={abstract.id} />
                <button type="submit" disabled={submitting} className="cap-btn">
                  Notify author
                </button>
              </Form>
              <span className="small cap-muted">
                {decision.notifyState === "emailed"
                  ? "Author emailed."
                  : decision.notifyState === "in_app"
                    ? "Author notified in-app."
                    : "Not notified yet."}
              </span>
            </div>
          </Stack>
        ) : null}

        <Stack as={Form} method="post">
          <input type="hidden" name="intent" value="decide" />
          <input type="hidden" name="abstractId" value={abstract.id} />

          <Stack as="fieldset" gap={3}>
            <legend className="small strong">Outcome</legend>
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
                {PRESENTATION_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {PRESENTATION_TYPE_LABELS[type]}
                  </option>
                ))}
              </select>
            </Field>
          ) : null}

          <RichTextField
            name="decisionMessage"
            label="Message to the author (optional)"
            tags={BODY_TAGS}
            lines="multi"
            initialHTML={decision?.decisionMessage ?? ""}
          />

          <button type="submit" disabled={submitting} className="cap-btn" data-variant="primary">
            {decision ? "Update decision" : "Save decision"}
          </button>
        </Stack>

        {decision ? (
          <Form method="post">
            <input type="hidden" name="intent" value="clear" />
            <input type="hidden" name="abstractId" value={abstract.id} />
            <button
              type="submit"
              disabled={submitting}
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
        ) : null}
      </div>
    </li>
  );
}
