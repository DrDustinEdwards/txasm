import { Pill } from "capsomer/react/status";
import { EDITION_STATUS_LABELS, type EditionStatus } from "~/lib/vocab";

const TONES = {
  draft: "muted",
  registration_open: "ok",
  submission_open: "ok",
  review: "info",
  decisions: "info",
  scheduled: "info",
  complete: "muted",
  archived: "muted",
} as const;

/** A meeting's stage as a pill: the word says it, the tone only groups open, in progress and finished. */
export function EditionStatusPill({ status }: { status: string }) {
  const known = status as EditionStatus;
  return <Pill tone={TONES[known] ?? "muted"}>{EDITION_STATUS_LABELS[known] ?? status}</Pill>;
}
