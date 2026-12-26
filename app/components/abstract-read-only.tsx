import { Text, Title } from "capsomer/react/text";
import { Stack } from "capsomer/react/stack";
import {
  DECISION_OUTCOME_LABELS,
  type DecisionOutcome,
  PRESENTATION_TYPE_LABELS,
  type PresentationType,
} from "~/lib/vocab";
import { RichText } from "capsomer/react/trusted-html";
import { Banner } from "capsomer/react/banner";
import { ButtonLink, Link } from "capsomer/react/link";
import { Pill } from "capsomer/react/status";
import {
  ABSTRACT_LEVEL_LABELS,
  ABSTRACT_STATUS_LABELS,
  ABSTRACT_STATUS_TONE,
  PRESENTATION_PREFERENCE_LABELS,
  type AbstractLevel,
  type AbstractStatus,
  type EditionStatus,
  type PresentationPreference,
} from "~/lib/vocab";
import { MemberHead } from "~/components/member-parts";
import { formatDeadline } from "~/lib/format";
import { abstractLockedLine } from "~/lib/window-notices";
import "~/styles/member.css";

export function DecisionPanel({
  decision,
}: {
  decision: {
    outcome: string;
    presentationType: string | null;
    decisionMessage: string | null;
  } | null;
}) {
  if (!decision) return null;
  const tone =
    decision.outcome === "accept" ? "ok" : decision.outcome === "reject" ? "crit" : "warn";
  return (
    <section role="status" className="cap-banner cap-stack" data-gap="3" data-tone={tone}>
      <Title as="h2" size={5}>
        Decision
      </Title>
      <Text size="small">
        <Text as="span" weight="strong">
          Outcome:
        </Text>{" "}
        {DECISION_OUTCOME_LABELS[decision.outcome as DecisionOutcome] ?? decision.outcome}
        {decision.presentationType
          ? ` (${
              PRESENTATION_TYPE_LABELS[decision.presentationType as PresentationType] ??
              decision.presentationType
            } presentation)`
          : ""}
      </Text>
      {decision.decisionMessage ? (
        <Stack gap={2}>
          <Title as="h3" size={6}>
            Message from the Organizers
          </Title>
          <RichText className="cap-text" data-size="small" html={decision.decisionMessage} />
        </Stack>
      ) : null}
    </section>
  );
}

function ReadOnlyAbstract({
  bodyText,
  authors,
  affiliations,
}: {
  bodyText: string;
  authors: Array<{
    firstName: string;
    lastName: string;
    isPresenting?: boolean;
    affiliationOrdinals?: number[];
  }>;
  affiliations: Array<{ institution: string }>;
}) {
  return (
    <Stack gap={6}>
      {bodyText.trim().length > 0 ? (
        <Stack as="section" gap={3}>
          <Title as="h2" size={4}>
            Abstract
          </Title>
          <RichText html={bodyText} />
        </Stack>
      ) : null}
      {authors.length > 0 ? (
        <Stack as="section" gap={3}>
          <Title as="h2" size={4}>
            Authors
          </Title>
          <ul className="member-bullets">
            {authors.map((a, i) => (
              <li key={i}>
                {`${a.firstName} ${a.lastName}`.trim()}
                {a.isPresenting ? " (presenting)" : ""}
                {a.affiliationOrdinals && a.affiliationOrdinals.length > 0 ? (
                  <Text as="span" size="small" tone="muted">
                    {` \u00b7 affiliation ${a.affiliationOrdinals.join(", ")}`}
                  </Text>
                ) : null}
              </li>
            ))}
          </ul>
        </Stack>
      ) : null}
      {affiliations.length > 0 ? (
        <Stack as="section" gap={3}>
          <Title as="h2" size={4}>
            Affiliations
          </Title>
          <ol className="numbered">
            {affiliations.map((a, i) => (
              <li key={i}>{a.institution}</li>
            ))}
          </ol>
        </Stack>
      ) : null}
    </Stack>
  );
}

// An abstract its author can no longer change (the deadline passed, or it is decided): the finished page.
export function AbstractReadOnlyPage({
  abstract,
  edition,
  categoryName,
  decision,
  authors,
  affiliations,
  submittedBy,
}: {
  abstract: {
    title: string;
    bodyText: string;
    status: AbstractStatus;
    level: string;
    presentationPreference: PresentationPreference;
  };
  edition: { name: string; status: EditionStatus; submissionDeadline: Date | null };
  categoryName: string | null;
  decision: Parameters<typeof DecisionPanel>[0]["decision"];
  authors: Array<{
    firstName: string;
    lastName: string;
    isPresenting: boolean;
    affiliationOrdinals: number[];
  }>;
  affiliations: Array<{ institution: string }>;
  /** For a co-author, who did not submit it: the person who did. */
  submittedBy?: string;
}) {
  return (
    <div className="member-page">
      <MemberHead
        crumbs={[{ label: "My Abstracts", href: "/my/abstracts" }, { label: "Abstract" }]}
        title={<RichText as="span" html={abstract.title} fallback="Untitled abstract" />}
        facts={
          <>
            <span>{edition.name}</span>
            <Pill tone={ABSTRACT_STATUS_TONE[abstract.status]}>
              {ABSTRACT_STATUS_LABELS[abstract.status]}
            </Pill>
            {abstract.level ? (
              <span>
                {ABSTRACT_LEVEL_LABELS[abstract.level as AbstractLevel] ?? abstract.level}
              </span>
            ) : null}
            {categoryName ? <span>{categoryName}</span> : null}
            <span>{PRESENTATION_PREFERENCE_LABELS[abstract.presentationPreference]}</span>
          </>
        }
      />
      <DecisionPanel decision={decision} />
      <Banner tone="neutral">
        {submittedBy === undefined ? (
          <>
            {abstractLockedLine({
              abstractStatus: abstract.status,
              edition: { ...edition, submissionOpensAt: null },
              when: (date) => formatDeadline(date) ?? "",
            })}{" "}
            To ask for a change, <Link to="/contact">contact the branch</Link>.
          </>
        ) : (
          `${submittedBy || "Another author"} submitted this abstract and makes any changes to it.`
        )}
      </Banner>
      <div className="member-reading">
        <ReadOnlyAbstract
          bodyText={abstract.bodyText}
          authors={authors}
          affiliations={affiliations}
        />
      </div>
      <div>
        <ButtonLink to="/my/abstracts" variant="secondary">
          Back to My Abstracts
        </ButtonLink>
      </div>
    </div>
  );
}
