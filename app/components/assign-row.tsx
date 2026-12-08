import { useState } from "react";
import { AbstractPickHead } from "~/components/abstract-pick-head";
import { Stack } from "capsomer/react/stack";
import { Text } from "capsomer/react/text";
import { Pill } from "capsomer/react/status";
import { htmlToText } from "@drdustinedwards/site-helpers/text";
import { ReviewerForms } from "~/components/reviewer-forms";
import { ABSTRACT_STATUS_LABELS, type AbstractStatus } from "~/lib/vocab";

type Forms = Parameters<typeof ReviewerForms>[0];

/**
 * One abstract on the Reviewers page as one compact block: the title and authors, then in one line who reviews it, its
 * status and the button that opens the assign forms underneath.
 */
export function AssignRow({
  editionId,
  abstract,
  assigned,
  names,
  reviewers,
  busy,
  picked,
  onPick,
  error,
}: {
  editionId: string;
  abstract: Forms["abstract"] & {
    title: string;
    authorNames: string[];
    own: boolean;
    status: string;
  };
  assigned: Forms["assigned"];
  names: string[];
  reviewers: Forms["reviewers"];
  busy: boolean;
  picked: boolean;
  onPick: () => void;
  error: string | null;
}) {
  const [open, setOpen] = useState(Boolean(error));
  const withdrawn = abstract.status === "withdrawn";
  const locked = abstract.own || withdrawn;
  return (
    <li className="row-pad">
      <div className="pick-row pick-row-compact">
        <AbstractPickHead
          abstract={abstract}
          form="bulk-assign"
          showBox={!locked}
          picked={picked}
          onPick={onPick}
        />
        <div className="pick-side">
          {withdrawn ? null : names.length === 0 ? (
            <Pill tone="warn">No reviewer</Pill>
          ) : (
            <Text as="span" size="small">
              {names.join(", ")}
            </Text>
          )}
          {abstract.own ? <Pill tone="warn">Your own abstract</Pill> : null}
          <Pill tone="muted">
            {ABSTRACT_STATUS_LABELS[abstract.status as AbstractStatus] ?? abstract.status}
          </Pill>
          {locked ? null : (
            <button
              type="button"
              className="cap-btn"
              data-size="sm"
              aria-expanded={open}
              aria-controls={`assign-${abstract.id}`}
              onClick={() => setOpen(!open)}
            >
              {names.length === 0 ? "Assign" : "Change"}
              <span className="cap-sr-only"> reviewers for {htmlToText(abstract.title)}</span>
            </button>
          )}
        </div>
        {locked || !open ? null : (
          <div className="pick-more" id={`assign-${abstract.id}`}>
            <Stack gap={2}>
              {error ? (
                <Text size="small" role="alert" tone="crit">
                  {error}
                </Text>
              ) : null}
              <ReviewerForms
                editionId={editionId}
                abstract={abstract}
                assigned={assigned}
                reviewers={reviewers}
                busy={busy}
              />
            </Stack>
          </div>
        )}
      </div>
    </li>
  );
}
