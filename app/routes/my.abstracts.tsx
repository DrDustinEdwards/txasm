import { Text, Title } from "capsomer/react/text";
import { Banner } from "capsomer/react/banner";
import { Empty } from "capsomer/react/empty";
import { Link, ButtonLink } from "capsomer/react/link";
import { plainTitle } from "~/lib/a11y-names";
import { Pill } from "capsomer/react/status";
import { formatDate } from "capsomer/behavior/time";
import type { Route } from "./+types/my.abstracts";
import { pageTitle } from "~/lib/site-meta";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { requireActor } from "~/lib/auth.server";
import { getDataAccess } from "~/lib/data-access";
import { DATE_TIME, formatDeadline } from "~/lib/format";
import {
  ABSTRACT_STATUS_LABELS,
  ABSTRACT_STATUS_TONE,
  DECISION_OUTCOME_LABELS,
  PRESENTATION_TYPE_LABELS,
  type DecisionOutcome,
  type PresentationType,
} from "~/lib/vocab";
import { MyCertificates, MyPagesNav, RowTitle } from "~/components/member-parts";
import { ConfirmForm } from "~/components/confirm-form";
import { AbstractSlotLine } from "~/components/abstract-slot";
import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { data, useActionData } from "react-router";
import { readForm } from "@dustinedwards/site-runtime/body";
import { formError, FORM_LIMIT } from "~/lib/form.server";
import "~/styles/member.css";

export const handle = { hydrate: true };

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "My Abstracts"));
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const { actor } = await requireActor(request);
  const { env } = context.get(cloudflareContext);
  const da = getDataAccess(env);
  // The same reads for any number of abstracts; the data layer limits each to the actor's own.
  const [abstracts, coAuthored, decisions, upcoming, certificates, registered] = await Promise.all([
    da.abstracts.listMineAll(actor),
    da.abstracts.listCoAuthored(actor),
    da.decisions.listForMine(actor),
    da.editions.listUpcoming(),
    da.certificates.mine(actor),
    da.checkIn.editionIds(actor),
  ]);
  // Each accepted abstract's slot on its meeting's program, once the program is published.
  const slots = await da.program.slotsFor(
    [...abstracts, ...coAuthored].filter((a) => a.status === "accepted").map((a) => a.id),
  );
  const registeredIn = new Set(registered);
  // The next step after an acceptance: registering for the meeting, while registration is open and the author has not.
  const accepted = new Set(
    [...abstracts, ...coAuthored]
      .filter((a) => a.status === "accepted" && !registeredIn.has(a.editionId))
      .map((a) => a.editionSlug),
  );
  return {
    certificates,
    register: upcoming
      .filter((meeting) => meeting.registration === "open" && accepted.has(meeting.slug))
      .map((meeting) => ({
        slug: meeting.slug,
        name: meeting.name,
        closes: meeting.registrationClosesAt,
      })),
    abstracts: abstracts.map((abstract) => ({
      ...abstract,
      decision: decisions.get(abstract.id) ?? null,
      slot: slots.get(abstract.id) ?? null,
    })),
    coAuthored: coAuthored.map((abstract) => ({
      ...abstract,
      slot: slots.get(abstract.id) ?? null,
    })),
    // What the author just did: the edit page redirects here with ?sent=, ?saved= or ?withdrawn=<id>.
    notice: justDid(new URL(request.url).searchParams, abstracts),
    // Meetings taking abstracts now, so a member can start one from here.
    open: upcoming
      .filter((meeting) => meeting.submission === "open")
      .map((meeting) => ({
        slug: meeting.slug,
        name: meeting.name,
        deadline: meeting.submissionDeadline,
        // A second abstract is allowed; the banner says the author already has one there.
        hasOne: abstracts.some((a) => a.editionSlug === meeting.slug && a.status !== "withdrawn"),
      })),
  };
}

// An author deletes a draft of their own; the data layer refuses anything that is not their draft.
export async function action({ request, context }: Route.ActionArgs) {
  const { actor } = await requireActor(request);
  const form = await readForm(request, FORM_LIMIT);
  if (form.get("intent") !== "delete-draft") {
    return data({ error: "Unknown action." }, { status: 400 });
  }
  try {
    await getDataAccess(context.get(cloudflareContext).env).abstracts.deleteOwnDraft(
      actor,
      String(form.get("abstractId") ?? ""),
    );
    return { ok: "Draft deleted." };
  } catch (error) {
    return formError(error);
  }
}

const JUST_DID = {
  sent: "Your abstract was submitted.",
  saved: "Your changes were saved.",
  withdrawn: "Your abstract was withdrawn.",
} as const;

export function justDid(params: URLSearchParams, abstracts: Array<{ id: string }>): string | null {
  for (const [key, message] of Object.entries(JUST_DID)) {
    const id = params.get(key);
    if (id && abstracts.some((a) => a.id === id)) return message;
  }
  return null;
}

const DECISION_TONE: Record<DecisionOutcome, "ok" | "warn" | "crit"> = {
  accept: "ok",
  revise: "warn",
  reject: "crit",
};

export default function MyAbstracts({ loaderData }: Route.ComponentProps) {
  const { abstracts, coAuthored, open, register, notice, certificates } = loaderData;
  const status = useActionStatus(useActionData<typeof action>());

  // Newest meeting first; the data layer already orders by last edit.
  const meetings = new Map<string, { name: string; items: typeof abstracts }>();
  for (const abstract of abstracts) {
    const group = meetings.get(abstract.editionId) ?? { name: abstract.editionName, items: [] };
    group.items.push(abstract);
    meetings.set(abstract.editionId, group);
  }

  return (
    <div className="member-page">
      <div className="member-head">
        <Title as="h1" size={2}>
          My Abstracts
        </Title>
        <MyPagesNav current="/my/abstracts" />
      </div>

      <FormStatus status={status} />
      {notice ? <Banner tone="ok">{notice}</Banner> : null}

      {open.map((meeting) => (
        <Banner
          key={meeting.slug}
          tone="info"
          title={`${meeting.name} is taking abstracts`}
          actions={
            <ButtonLink to={`/submit/${meeting.slug}`} variant="primary">
              {meeting.hasOne ? "Submit Another Abstract" : "Submit an Abstract"}
            </ButtonLink>
          }
        >
          {[
            meeting.hasOne ? "You have an abstract for this meeting." : null,
            meeting.deadline ? `Deadline ${formatDeadline(meeting.deadline)}.` : null,
          ]
            .filter(Boolean)
            .join(" ")}
        </Banner>
      ))}

      {register.map((meeting) => (
        <Banner
          key={meeting.slug}
          tone="ok"
          title={`Your abstract is accepted for the ${meeting.name}`}
          actions={
            <ButtonLink
              to={`/meetings/${meeting.slug}/register`}
              variant="primary"
              data-no-prefetch
            >
              Register
            </ButtonLink>
          }
        >
          {meeting.closes ? `Registration closes ${formatDeadline(meeting.closes)}.` : null}
        </Banner>
      ))}

      {abstracts.length === 0 && coAuthored.length === 0 ? (
        <Empty kind="nothing-yet" title="You have not started an abstract yet." />
      ) : (
        [...meetings.entries()].map(([editionId, group]) => (
          <section key={editionId} aria-labelledby={`m-${editionId}`} className="member-section">
            <header>
              <Title as="h2" size={4} id={`m-${editionId}`}>
                {group.name}
              </Title>
            </header>
            <ul className="member-rows">
              {group.items.map((abstract) => {
                const decision = abstract.decision;
                return (
                  <li key={abstract.id}>
                    <div className="member-row-main">
                      <RowTitle
                        to={`/abstracts/${abstract.id}/edit`}
                        html={abstract.title}
                        fallback="Untitled abstract"
                      />
                      <Text size="small" tone="muted">
                        {decision
                          ? `Decision: ${
                              DECISION_OUTCOME_LABELS[decision.outcome as DecisionOutcome] ??
                              decision.outcome
                            }${
                              decision.presentationType
                                ? `, ${(
                                    PRESENTATION_TYPE_LABELS[
                                      decision.presentationType as PresentationType
                                    ] ?? decision.presentationType
                                  ).toLowerCase()}`
                                : ""
                            }.`
                          : ""}{" "}
                        {abstract.status === "draft" || !abstract.submittedAt
                          ? `Last edited ${formatDate(abstract.updatedAt, DATE_TIME)}.`
                          : `Submitted ${formatDate(abstract.submittedAt, DATE_TIME)}.`}
                      </Text>
                      {abstract.slot ? (
                        <AbstractSlotLine
                          slot={abstract.slot}
                          calendarHref={`/meetings/${abstract.slot.editionSlug}/abstracts/${abstract.id}/calendar.ics`}
                        />
                      ) : null}
                    </div>
                    <div className="member-row-side">
                      {decision ? (
                        <Pill tone={DECISION_TONE[decision.outcome as DecisionOutcome] ?? "warn"}>
                          {DECISION_OUTCOME_LABELS[decision.outcome as DecisionOutcome] ??
                            decision.outcome}
                        </Pill>
                      ) : (
                        <Pill tone={ABSTRACT_STATUS_TONE[abstract.status]}>
                          {ABSTRACT_STATUS_LABELS[abstract.status]}
                        </Pill>
                      )}
                      <Link to={`/abstracts/${abstract.id}/edit`}>
                        {abstract.status === "draft"
                          ? "Continue"
                          : abstract.editable
                            ? "View or edit"
                            : "View"}
                        <span className="cap-sr-only">
                          {" "}
                          {plainTitle(abstract.title, "untitled draft")}
                        </span>
                      </Link>
                      {abstract.status === "draft" ? (
                        <ConfirmForm
                          intent="delete-draft"
                          fields={{ abstractId: abstract.id }}
                          confirm={{
                            title: `Delete ${plainTitle(abstract.title, "this untitled draft")}?`,
                            action: "Delete Draft",
                          }}
                        >
                          Delete Draft
                          <span className="cap-sr-only">
                            {" "}
                            {plainTitle(abstract.title, "untitled draft")}
                          </span>
                        </ConfirmForm>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        ))
      )}
      {coAuthored.length > 0 ? (
        <section aria-labelledby="co-authored" className="member-section">
          <header>
            <Title as="h2" size={4} id="co-authored">
              Co-Authored
            </Title>
          </header>
          <ul className="member-rows">
            {coAuthored.map((abstract) => (
              <li key={abstract.id}>
                <div className="member-row-main">
                  <RowTitle
                    to={`/abstracts/${abstract.id}`}
                    html={abstract.title}
                    fallback="Untitled abstract"
                  />
                  <Text size="small" tone="muted">
                    {abstract.editionName}
                    {abstract.submitter ? `. Submitted by ${abstract.submitter}` : ""}
                    {abstract.submittedAt
                      ? ` ${formatDate(abstract.submittedAt, DATE_TIME)}.`
                      : "."}
                  </Text>
                  {abstract.slot ? (
                    <AbstractSlotLine
                      slot={abstract.slot}
                      calendarHref={`/meetings/${abstract.slot.editionSlug}/abstracts/${abstract.id}/calendar.ics`}
                    />
                  ) : null}
                </div>
                <div className="member-row-side">
                  <Pill tone={ABSTRACT_STATUS_TONE[abstract.status]}>
                    {ABSTRACT_STATUS_LABELS[abstract.status]}
                  </Pill>
                  <Link to={`/abstracts/${abstract.id}`}>
                    View
                    <span className="cap-sr-only">
                      {" "}
                      {plainTitle(abstract.title, "untitled abstract")}
                    </span>
                  </Link>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <MyCertificates certificates={certificates} />
    </div>
  );
}
