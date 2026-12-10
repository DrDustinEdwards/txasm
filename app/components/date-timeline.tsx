import { formatDate } from "capsomer/behavior/time";
import { MEETING_ZONE } from "~/lib/format";

// A short run of dated steps in the order they fall, the next one marked, past ones quiet. A list of dates, not a
// scroll-filled process (Capsomer's Timeline is that), so it is built here; written to move into Capsomer unchanged:
// it takes plain steps and knows nothing of meetings.
export interface DateStep {
  key: string;
  label: string;
  at: Date;
  state: "past" | "next" | "later";
}

export function DateTimeline({ steps, label }: { steps: readonly DateStep[]; label: string }) {
  return (
    <ol className="date-timeline" aria-label={label}>
      {steps.map((step) => (
        <li
          key={step.key}
          className="date-step"
          data-state={step.state}
          aria-current={step.state === "next" ? "date" : undefined}
        >
          <span className="date-step-dot" aria-hidden="true" />
          <span className="date-step-label">{step.label}</span>
          <time className="date-step-date" dateTime={step.at.toISOString()}>
            {formatDate(step.at, { style: "medium", zone: MEETING_ZONE })}
          </time>
          <span className="date-step-time">
            {formatDate(step.at, { style: "time", zone: MEETING_ZONE })}
          </span>
          {step.state === "next" ? <span className="date-step-flag">Next</span> : null}
          {step.state === "past" ? <span className="cap-sr-only">, passed</span> : null}
        </li>
      ))}
    </ol>
  );
}
