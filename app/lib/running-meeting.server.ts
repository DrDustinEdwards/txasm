import { can, isChairAnywhere, type Actor, type getDataAccess } from "~/lib/data-access";
import { FINISHED_STAGES } from "~/lib/data-access/attention";

/**
 * The meeting a Features card or a Guides step links into, for this person: the soonest real one not finished, else
 * the newest they may open, else none.
 */
export async function runningMeetingId(
  actor: Actor,
  editions: ReturnType<typeof getDataAccess>["editions"],
): Promise<string | null> {
  const rows =
    can(actor, "meetings") || can(actor, "registrations")
      ? await editions.list(actor)
      : isChairAnywhere(actor)
        ? await editions.listForChair(actor)
        : [];
  const real = rows.filter((edition) => !edition.isTest);
  const running = real
    .filter((edition) => !(FINISHED_STAGES as readonly string[]).includes(edition.status))
    .sort(
      (a, b) =>
        (a.meetingStartsAt?.getTime() ?? Infinity) - (b.meetingStartsAt?.getTime() ?? Infinity),
    );
  return (running[0] ?? real[0])?.id ?? null;
}
