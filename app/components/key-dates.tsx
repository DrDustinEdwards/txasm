import "capsomer/date-timeline.css";
import { DateTimeline } from "capsomer/react/date-timeline";
import { Stack } from "capsomer/react/stack";
import { Title } from "capsomer/react/text";
import { MEETING_ZONE } from "~/lib/format";
import type { Milestone } from "~/lib/meeting-timeline";

/** A meeting's public dates (publicTimeline), marked as the overview marks them; nothing when it has none. */
export function KeyDates({ steps }: { steps: Milestone[] }) {
  return steps.length > 0 ? (
    <Stack as="section" gap={3} aria-labelledby="key-dates">
      <Title as="h2" size={4} id="key-dates">
        Key Dates
      </Title>
      <DateTimeline label="Key Dates, Earliest First" steps={steps} zone={MEETING_ZONE} dateOnly />
    </Stack>
  ) : null;
}
