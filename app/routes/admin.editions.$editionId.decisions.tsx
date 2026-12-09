import { useActionData } from "react-router";
import { emailEnabled } from "~/lib/email.server";
import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { Banner } from "capsomer/react/banner";
import { Empty } from "capsomer/react/empty";
import { ButtonLink, routerRenderLink } from "capsomer/react/link";
import { Pagination } from "capsomer/react/pagination";
import { DecisionRow } from "~/components/decision-row";
import { isUndecided, notifyMessage } from "~/lib/decision-words";
import { AdminAction } from "~/components/admin-action";
import { AdminPage } from "~/components/admin-page";
import { findHref, findList, PageFind, TickBar, useTicked } from "~/components/page-find";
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
import { loggedDecisionSender } from "~/lib/outreach.server";
import { readForm } from "@dustinedwards/site-runtime/body";
import { formError, FORM_LIMIT } from "~/lib/form.server";
import { htmlToText, plural } from "@drdustinedwards/site-helpers/text";
import "capsomer/toolbar.css";
import "capsomer/rich-text-field.css";
import "capsomer/disclosure.css";
import "capsomer/pagination.css";
import "~/styles/admin-pages.css";
import { ConfirmForm } from "~/components/confirm-form";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Decisions"));
}

const PER_PAGE = 20;
const SHOWS = ["all", "undecided", "staged", "released"] as const;

// Said wherever a release would mail the authors while the site's mail is switched off.
const EMAIL_OFF = "Email is switched off, so nobody is emailed.";

export async function loader({ request, params, context }: Route.LoaderArgs) {
  const { actor, da, edition } = await requireChairEdition(request, params.editionId);
  const emailOn = emailEnabled(context.get(cloudflareContext).env);
  const all = await da.decisions.listForEdition(actor, params.editionId);
  const { rows, ...list } = findList(all, new URL(request.url), {
    shows: SHOWS,
    keep: {
      all: () => true,
      undecided: isUndecided,
      staged: (a) => Boolean(a.decision && !a.decision.released),
      released: (a) => Boolean(a.decision?.released),
    },
    text: (a) => `${htmlToText(a.title)} ${a.authorNames.join(" ")}`,
    perPage: PER_PAGE,
  });
  return { edition, abstracts: rows, emailOn, ...list };
}

export async function action({ request, context, params }: Route.ActionArgs) {
  const { actor } = await requireChair(request, params.editionId);
  const { env } = context.get(cloudflareContext);
  const da = getDataAccess(env);
  const form = await readForm(request, FORM_LIMIT);
  const intent = String(form.get("intent") ?? "");
  const sendDecision = loggedDecisionSender(env, da, actor, params.editionId);
  const abstractId = String(form.get("abstractId") ?? "");

  try {
    if (intent === "notify") {
      // The send's own outcome, kept as it passes, says whether mail is off or the send failed.
      let outcome: Awaited<ReturnType<typeof sendDecision>> | null = null;
      await da.decisions.notifyAuthor(actor, abstractId, async (payload) => {
        outcome = await sendDecision(payload);
        return outcome;
      });
      return { ok: notifyMessage(outcome), abstractId };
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
        ok: `Saved ${plural(r.decided, "decision")}, not released yet.`,
        skipped: r.skipped,
      };
    }

    if (intent === "release") {
      const r = await da.decisions.releaseDecisions(actor, params.editionId, sendDecision);
      return {
        ok: `Released ${r.released}.${emailEnabled(env) ? "" : ` ${EMAIL_OFF}`}${r.failed ? ` ${r.failed} not notified${r.firstError ? ` (${r.firstError})` : ""}.` : ""}${r.held ? ` ${r.held} of your own ${r.held === 1 ? "abstract was" : "abstracts were"} left for another chair or an admin.` : ""}`,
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
      return { ok: "Decision saved, not released yet.", abstractId };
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

export default function Decisions({ loaderData }: Route.ComponentProps) {
  const { edition, abstracts, emailOn, q, show, counts, page, pageCount, total } = loaderData;
  const actionData = useActionData<typeof action>();
  const status = useActionStatus(actionData);
  const { picked, setPicked, toggle } = useTicked();
  const base = `/admin/editions/${edition.id}/decisions`;
  const undecidedHere = abstracts.filter((a) => isUndecided(a) && !a.own);
  const stagedLabel = plural(counts.staged, "unreleased decision");
  const hrefFor = findHref(base, q, show);

  return (
    <AdminPage
      title="Decisions"
      edition={edition}
      actions={
        <ButtonLink to={`/admin/editions/${edition.id}/abstracts/export`} size="sm" reloadDocument>
          Download spreadsheet
        </ButtonLink>
      }
    >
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
            <AdminAction to={`/admin/editions/${edition.id}`} button>
              Check the submission dates
            </AdminAction>
          }
        />
      ) : (
        <>
          {counts.staged > 0 ? (
            <Banner
              tone="info"
              actions={
                <ConfirmForm
                  intent="release"
                  fields={{}}
                  confirm={{
                    title: `Release ${stagedLabel}?`,
                    body: [
                      emailOn
                        ? "Each author sees the decision on My Abstracts and is emailed it."
                        : `Each author sees the decision on My Abstracts. ${EMAIL_OFF}`,
                    ],
                    action: "Release decisions",
                  }}
                  variant="primary"
                >
                  Release {stagedLabel}
                </ConfirmForm>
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
            <TickBar
              id="bulk-decide"
              intent="accept-many"
              label="Accept the ticked abstracts"
              ids={undecidedHere.map((a) => a.id)}
              picked={picked}
              setPicked={setPicked}
              choice={{
                name: "presentationType",
                label: "Accept the ticked abstracts as",
                defaultValue: "poster",
                options: PRESENTATION_TYPES.map((type) => ({
                  value: type,
                  label: PRESENTATION_TYPE_LABELS[type],
                })),
              }}
              submit="Accept ticked"
            />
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
    </AdminPage>
  );
}
