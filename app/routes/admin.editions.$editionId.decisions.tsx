import { useActionData } from "react-router";
import { emailEnabled } from "~/lib/email.server";
import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { Banner } from "capsomer/react/banner";
import { Empty } from "capsomer/react/empty";
import { Link } from "capsomer/react/link";
import { Pill } from "capsomer/react/status";
import { RichText } from "capsomer/react/trusted-html";
import { NativeSelect } from "capsomer/react/select-native";
import {
  DecisionPanel,
  OUTCOME_TONES,
  searchText,
  type AbstractRow,
} from "~/components/decision-row";
import { AdminList, type AdminListColumn } from "~/components/admin-list";
import { PageMenu } from "~/components/page-menu";
import { EditToggle, useOpenRows } from "~/components/row-edit";
import { queryList, type ListSpec } from "capsomer/behavior/admin-list";
import {
  isSettled,
  isUndecided,
  isUntold,
  notifyMessage,
  releaseMessage,
} from "~/lib/decision-words";
import { AdminAction } from "~/components/admin-action";
import { AdminPage } from "~/components/admin-page";
import type { Route } from "./+types/admin.editions.$editionId.decisions";
import { pageTitle } from "~/lib/site-meta";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { requireChair, requireChairEdition } from "~/lib/auth.server";
import { PublicWaits } from "~/components/public-waits";
import { publicWaits } from "~/lib/data-access/program-model";
import { can, getDataAccess } from "~/lib/data-access";
import {
  ABSTRACT_STATUS_LABELS,
  type AbstractStatus,
  DECISION_OUTCOMES,
  PRESENTATION_TYPES,
  PRESENTATION_TYPE_LABELS,
  DECISION_OUTCOME_ACTIONS,
  type DecisionOutcome,
  type PresentationType,
  reviewSummary,
} from "~/lib/vocab";
import { loggedDecisionSender } from "~/lib/outreach.server";
import { selectionMatches, selectionToken } from "~/lib/selection-token.server";
import { BulkConfirm } from "~/components/bulk-confirm";
import { readForm } from "@dustinedwards/site-runtime/body";
import { formError, FORM_LIMIT } from "~/lib/form.server";
import { htmlToText, plural } from "@drdustinedwards/site-helpers/text";
import "capsomer/toolbar.css";
import "capsomer/rich-text-field.css";
import "capsomer/disclosure.css";
import "~/styles/admin-pages.css";
import { ConfirmForm } from "~/components/confirm-form";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Decisions"));
}

const PER_PAGE = 30;

// Said wherever a release would mail the authors while the site's mail is switched off.
const EMAIL_OFF = "Email is switched off, so nobody is emailed.";

type Abstract = AbstractRow;

/** The table's address: ?q=&show=&sort=&dir=&page=. */
const spec: ListSpec<Abstract> = {
  search: searchText,
  filters: [
    {
      key: "show",
      label: "Show",
      options: [
        { value: "all", label: "All Abstracts", test: () => true },
        { value: "undecided", label: "No Decision Yet", test: isUndecided },
        {
          value: "staged",
          label: "Not Released",
          test: (a) => Boolean(a.decision && !a.decision.released),
        },
        { value: "released", label: "Released", test: (a) => Boolean(a.decision?.released) },
      ],
    },
  ],
  sorts: {
    title: (a) => htmlToText(a.title),
    reviews: (a) => a.reviewCount,
    decision: (a) =>
      a.decision ? DECISION_OUTCOME_ACTIONS[a.decision.outcome as DecisionOutcome] : null,
  },
  sort: { key: "title", dir: "asc" },
  perPage: PER_PAGE,
};

export async function loader({ request, params, context }: Route.LoaderArgs) {
  const { actor, da, edition } = await requireChairEdition(request, params.editionId);
  const emailOn = emailEnabled(context.get(cloudflareContext).env);
  const all = await da.decisions.listForEdition(actor, params.editionId);
  const { matching: _matching, ...list } = queryList(all, new URL(request.url), spec);
  const unreleased = all.filter((a) => a.decision && !a.decision.released).length;
  const untold = all.filter(isUntold).length;
  const waits = publicWaits(edition);
  return {
    edition,
    waits,
    canSetUp: can(actor, "meetings", params.editionId),
    emailOn,
    list,
    unreleased,
    untold,
  };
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
      await da.decisions.notifyAuthor(
        actor,
        abstractId,
        async (payload) => {
          outcome = await sendDecision(payload);
          return outcome;
        },
        params.editionId,
      );
      return { ok: notifyMessage(outcome), abstractId };
    }

    if (intent === "accept-many") {
      const type = String(form.get("presentationType") ?? "");
      const abstractIds = [...new Set(form.getAll("abstractId").map(String))];
      if (!(PRESENTATION_TYPES as readonly string[]).includes(type)) {
        return { error: "Choose poster or oral." };
      }
      if (abstractIds.length === 0) return { error: "Select at least one abstract." };
      const secret = env.BETTER_AUTH_SECRET;
      const selection = (ids: string[]) => ({
        userId: actor.userId,
        editionId: params.editionId,
        what: `accept-many:${type}`,
        ids,
      });
      const token = String(form.get("confirmToken") ?? "");
      if (token) {
        // The second step: the rows posted must be exactly those the first step showed and signed.
        if (!(await selectionMatches(secret, selection(abstractIds), token))) {
          return {
            error: "The selection changed since you reviewed it. Choose the abstracts again.",
          };
        }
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
      // The first step decides nothing. It names the abstracts this would accept (undecided, not the chair's own, in
      // this meeting) and signs them, and the page asks.
      const all = await da.decisions.listForEdition(actor, params.editionId);
      const wanted = new Set(abstractIds);
      const shown = all.filter((a) => wanted.has(a.id) && isUndecided(a) && !a.own);
      if (shown.length === 0) {
        return {
          error:
            "None of the selected abstracts can be accepted here: each already has a decision, is withdrawn, or is your own.",
        };
      }
      const ids = shown.map((a) => a.id);
      return {
        confirm: {
          type,
          token: await selectionToken(secret, selection(ids)),
          left: abstractIds.length - shown.length,
          rows: shown.map((a) => ({ id: a.id, name: htmlToText(a.title) || "Untitled" })),
        },
      };
    }

    if (intent === "release") {
      const r = await da.decisions.releaseDecisions(
        actor,
        params.editionId,
        sendDecision,
        form.has("shown") ? Number(form.get("shown")) : undefined,
      );
      return { ok: releaseMessage(r, emailEnabled(env)) };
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

export default function Decisions({ loaderData }: Route.ComponentProps) {
  const { edition, waits, canSetUp, emailOn, list, unreleased, untold } = loaderData;
  const actionData = useActionData<typeof action>();
  const status = useActionStatus(actionData);
  const { open, toggle } = useOpenRows();
  const base = `/admin/editions/${edition.id}/decisions`;
  const confirming = Boolean(actionData && "confirm" in actionData && actionData.confirm);
  // A release also mails the authors an earlier one could not, so it is offered for them alone too.
  const release =
    unreleased > 0
      ? {
          label: `Release ${unreleased} Unreleased ${unreleased === 1 ? "Decision" : "Decisions"}`,
          note: "Authors are not told until you release their decisions.",
          action: "Release Decisions",
        }
      : {
          label: `Email ${plural(untold, "Author")}`,
          note: `${plural(untold, "author")} could not be emailed a released decision.`,
          action: "Send Email",
        };
  // A withdrawn abstract is no longer decided; a chair's own abstract is decided by another chair or an admin.
  const locked = (a: Abstract) => a.status === "withdrawn" || a.own;

  const columns: AdminListColumn<Abstract>[] = [
    {
      key: "title",
      header: "Abstract",
      sortable: true,
      cell: (a) => (
        <>
          <Link to={`/admin/editions/${edition.id}/review/${a.id}`} className="clamp-2">
            <RichText as="span" html={a.title} fallback="Untitled" />
          </Link>
          <span className="sub">
            {a.authorNames.length > 0 ? a.authorNames.join(", ") : "No authors listed"}
          </span>
        </>
      ),
    },
    {
      key: "reviews",
      header: "Reviews",
      sortable: true,
      drop: 2,
      cell: (a) => reviewSummary(a.reviewCount, a.recommendationSummary),
    },
    {
      key: "decision",
      header: "Decision",
      sortable: true,
      phone: "key",
      cell: (a) => {
        const decision = a.decision;
        if (!decision) {
          return (
            <>
              <Pill tone="muted">
                {isSettled(a.status)
                  ? ABSTRACT_STATUS_LABELS[a.status as AbstractStatus]
                  : "No Decision"}
              </Pill>
              {a.own ? (
                <>
                  {" "}
                  <Pill tone="warn">Your Own</Pill>
                </>
              ) : null}
            </>
          );
        }
        const type = decision.presentationType
          ? (PRESENTATION_TYPE_LABELS[decision.presentationType as PresentationType] ??
            decision.presentationType)
          : null;
        return (
          <>
            <Pill tone={OUTCOME_TONES[decision.outcome as DecisionOutcome] ?? "muted"}>
              {DECISION_OUTCOME_ACTIONS[decision.outcome as DecisionOutcome] ?? decision.outcome}
              {type ? `, ${type}` : ""}
            </Pill>{" "}
            <Pill tone={decision.released ? "ok" : "warn"}>
              {decision.released ? "Released" : "Not Released"}
            </Pill>
            {a.own ? (
              <>
                {" "}
                <Pill tone="warn">Your Own</Pill>
              </>
            ) : null}
          </>
        );
      },
    },
  ];

  return (
    <AdminPage
      title="Decisions"
      edition={edition}
      actions={
        <PageMenu
          items={[
            {
              label: "Download Spreadsheet",
              href: `/admin/editions/${edition.id}/abstracts/export`,
            },
          ]}
        />
      }
    >
      <FormStatus status={status} />
      <PublicWaits text={waits} editionId={edition.id} canSetUp={canSetUp} />
      {actionData && "skipped" in actionData && actionData.skipped?.length ? (
        <Banner
          tone="info"
          title="Some Abstracts Were Skipped"
          body={
            <ul>
              {actionData.skipped.map((item) => (
                <li key={item.abstractId}>
                  {htmlToText(list.rows.find((a) => a.id === item.abstractId)?.title ?? "") ||
                    "An abstract"}
                  . {item.reason}
                </li>
              ))}
            </ul>
          }
        />
      ) : null}

      {actionData && "confirm" in actionData && actionData.confirm ? (
        <BulkConfirm
          intent="accept-many"
          title={`Accept ${plural(actionData.confirm.rows.length, "Abstract")}?`}
          lead={`Each is accepted as ${actionData.confirm.type === "oral" ? "an oral" : "a poster"} presentation and saved as a decision that is not released yet. ${
            emailOn
              ? "No one is emailed now: authors see and are emailed their decisions only when you release them."
              : `Authors see their decisions only when you release them. ${EMAIL_OFF}`
          }${actionData.confirm.left > 0 ? ` ${plural(actionData.confirm.left, "selected abstract")} cannot be accepted here (already decided, withdrawn, or your own) and ${actionData.confirm.left === 1 ? "is" : "are"} left out.` : ""}`}
          rows={actionData.confirm.rows}
          rowNoun="abstract"
          rowField="abstractId"
          fields={{ presentationType: actionData.confirm.type }}
          token={actionData.confirm.token}
          submit={`Accept ${plural(actionData.confirm.rows.length, "Abstract")}`}
          busy="Accepting..."
          cancelTo={base}
        />
      ) : null}

      {(unreleased > 0 || (untold > 0 && emailOn)) && !confirming ? (
        <div data-tour="release">
          <Banner
            tone="info"
            actions={
              <ConfirmForm
                intent="release"
                fields={{ shown: String(unreleased) }}
                confirm={{
                  title: `${release.label}?`,
                  body: [
                    emailOn
                      ? "Each author sees the decision on My Abstracts and is emailed it."
                      : `Each author sees the decision on My Abstracts. ${EMAIL_OFF}`,
                  ],
                  action: release.action,
                }}
                variant="primary"
              >
                {release.label}
              </ConfirmForm>
            }
          >
            {release.note}
          </Banner>
        </div>
      ) : null}

      <AdminList
        base={base}
        spec={spec}
        view={list}
        columns={columns}
        caption="Abstracts"
        noun="abstracts"
        searchLabel="Search by Title or Author"
        rowName={(a) => htmlToText(a.title) || "Untitled"}
        selectable={(a) => isUndecided(a) && !a.own}
        rowAction={(a) =>
          locked(a) ? null : (
            <EditToggle
              open={open.has(a.id)}
              onToggle={() => toggle(a.id)}
              label={a.decision ? "Change" : "Decide"}
              subject={`decision for ${htmlToText(a.title)}`}
            />
          )
        }
        rowDetail={(a) => (open.has(a.id) && !locked(a) ? <DecisionPanel abstract={a} /> : null)}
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
          id: "bulk-decide",
          action: base,
          idField: "abstractId",
          choice: (
            <NativeSelect
              name="presentationType"
              form="bulk-decide"
              size="sm"
              aria-label="Presentation Type for the Selected Abstracts"
              defaultValue="poster"
              options={PRESENTATION_TYPES.map((type) => ({
                value: type,
                label: PRESENTATION_TYPE_LABELS[type],
              }))}
            />
          ),
          actions: [{ id: "accept-many", label: "Accept", submit: true }],
        }}
      />
    </AdminPage>
  );
}
