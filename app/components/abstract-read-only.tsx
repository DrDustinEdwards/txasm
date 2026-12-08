import { Text, Title } from "capsomer/react/text";
import { Stack } from "capsomer/react/stack";
import {
  DECISION_OUTCOME_LABELS,
  type DecisionOutcome,
  PRESENTATION_TYPE_LABELS,
  type PresentationType,
} from "~/lib/vocab";
import { RichText } from "capsomer/react/trusted-html";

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
            Message from the organizers
          </Title>
          <RichText className="cap-text" data-size="small" html={decision.decisionMessage} />
        </Stack>
      ) : null}
    </section>
  );
}

export function ReadOnlyAbstract({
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
                    {" "}
                    , affiliation {a.affiliationOrdinals.join(", ")}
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
