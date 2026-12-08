import { formatDate } from "capsomer/behavior/time";
import { Text } from "capsomer/react/text";
import { RichText } from "capsomer/react/trusted-html";
import { DATE_TIME } from "~/lib/format";
import { competitionGroupLabel, type StudentLevel } from "~/lib/vocab";

export interface JudgingEntry {
  code: string | null;
  title: string;
  presenter: string;
  level: StudentLevel;
  format: "oral" | "poster" | null;
  session: { title: string; startsAt: Date | null; location: string | null } | null;
}

/** What a judge needs to find a presentation: its code and title, who presents, its group and its session. */
export function JudgingEntryLines({ entry }: { entry: JudgingEntry }) {
  const { session } = entry;
  const where = session
    ? [
        session.title,
        session.startsAt ? formatDate(session.startsAt, DATE_TIME) : null,
        session.location,
      ]
    : [];
  return (
    <>
      <Text weight="strong">
        {entry.code ? `${entry.code} ` : ""}
        <RichText as="span" html={entry.title} fallback="Untitled" />
      </Text>
      <Text size="small" tone="muted">
        {[entry.presenter, competitionGroupLabel(entry.level, entry.format), ...where]
          .filter(Boolean)
          .join(" · ")}
      </Text>
    </>
  );
}
