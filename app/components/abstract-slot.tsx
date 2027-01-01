import "~/styles/abstract-slot.css";
import { Text } from "capsomer/react/text";
import { ButtonLink } from "capsomer/react/link";
import { slotWhen, type SlotTimes } from "~/lib/meeting-display";

/** The calendar file of one abstract's slot. */
export const slotCalendarHref = (slot: { editionSlug: string }, abstractId: string) =>
  `/meetings/${slot.editionSlug}/abstracts/${abstractId}/calendar.ics`;

/** An abstract's slot on the published program: when, the session and room, and an Add to Calendar file. */
export function AbstractSlotLine({
  slot,
  calendarHref,
}: {
  slot: SlotTimes & { sessionTitle: string; location: string | null };
  calendarHref: string;
}) {
  const when = slotWhen(slot);
  const where = [slot.sessionTitle, slot.location].filter(Boolean).join(" · ");
  return (
    <div className="abstract-slot">
      <div>
        {when ? <Text>{when}</Text> : null}
        {where ? <Text tone="muted">{where}</Text> : null}
      </div>
      {when ? (
        <ButtonLink href={calendarHref} size="sm" download>
          Add to Calendar
        </ButtonLink>
      ) : null}
    </div>
  );
}
