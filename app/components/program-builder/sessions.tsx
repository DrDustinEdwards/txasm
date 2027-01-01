import { WithSubject } from "~/components/hidden-subject";
import { Stack } from "capsomer/react/stack";
import { MEETING_ZONE, MEETING_ZONE_NAME } from "~/lib/format";
import { Form } from "react-router";
import { Panel } from "capsomer/react/panel";
import { clockOf, sessionDay } from "~/lib/session-clock";
import { slotLabel, type ScheduleSlot } from "capsomer/behavior/schedule";
import type { ProgramAbstractOption, ProgramSessionResolved } from "~/lib/data-access";
import { TextField } from "capsomer/react/field";
import { Disclosure } from "capsomer/react/disclosure";
import { AddItemForms, SessionItems } from "./items";
import { type SpeakerOption } from "./shared";
import { InvitationField } from "~/components/invitation-field";
import { INVITATION_LABELS } from "~/lib/vocab";
import { moveName } from "~/lib/a11y-names";
import { ConfirmForm } from "~/components/confirm-form";

export function SessionFields({
  session,
  defaultDate,
}: {
  session?: ProgramSessionResolved;
  defaultDate?: string;
}) {
  const idBase = session ? session.id : "new";
  return (
    <div className="cap-grid" data-cols="2">
      <div className="span-2">
        <TextField
          id={`title-${idBase}`}
          label="Title"
          name="title"
          type="text"
          required
          defaultValue={session?.title ?? ""}
        />
      </div>
      <TextField
        id={`date-${idBase}`}
        label="Date"
        name="sessionDate"
        type="date"
        defaultValue={(session ? sessionDay(session) : defaultDate) ?? ""}
      />
      <TextField
        id={`loc-${idBase}`}
        label="Room"
        name="location"
        type="text"
        defaultValue={session?.location ?? ""}
      />
      {/* The date is typed once: Starts and Ends are times on it. */}
      <TextField
        id={`start-${idBase}`}
        name="startsTime"
        label={`Starts (${MEETING_ZONE_NAME})`}
        type="time"
        defaultValue={clockOf(session?.startsAt ?? null)}
      />
      <TextField
        id={`end-${idBase}`}
        name="endsTime"
        label={`Ends (${MEETING_ZONE_NAME})`}
        type="time"
        defaultValue={clockOf(session?.endsAt ?? null)}
      />
      <TextField
        id={`mod-${idBase}`}
        label="Moderator (Optional)"
        name="moderator"
        type="text"
        defaultValue={session?.moderator ?? ""}
      />
      <TextField
        id={`mod-email-${idBase}`}
        label="Moderator Email for Their Record"
        name="moderatorEmail"
        type="email"
        autoComplete="off"
        help="Links them to the person on file with this address. It is not stored."
      />
      <InvitationField
        id={`mod-invitation-${idBase}`}
        name="moderatorInvitation"
        label="Moderator Invitation"
        value={session?.moderatorInvitation}
      />
    </div>
  );
}

// `level` is the heading level Capsomer's Schedule gives the session's title.
export function SessionCard({
  session,
  level,
  moves,
  busy,
  unplaced,
  speakers,
}: {
  session: ProgramSessionResolved;
  level: 3 | 4 | 5;
  /** Which ways it can be moved: a session with a time is listed by it. */
  moves: { up: boolean; down: boolean };
  busy: boolean;
  unplaced: ProgramAbstractOption[];
  speakers: SpeakerOption[];
}) {
  const H = `h${level}` as "h3" | "h4" | "h5";
  const Sub = `h${level + 1}` as "h4" | "h5" | "h6";
  return (
    <Panel>
      <Stack>
        <div className="cap-spread">
          <div>
            <H className="item-title">{session.title}</H>
            <p className="cap-meta">
              {session.location ? session.location : "No room set"} ·{" "}
              {slotLabel(
                session.startsAt?.getTime() ?? null,
                session.endsAt?.getTime() ?? null,
                MEETING_ZONE,
              )}
            </p>
            {session.moderator ? (
              <p className="cap-meta">
                Moderated by {session.moderator}
                {session.moderatorInvitation
                  ? ` (${INVITATION_LABELS[session.moderatorInvitation].toLowerCase()})`
                  : ""}
              </p>
            ) : null}
          </div>
          {moves.up || moves.down ? (
            <Form method="post" className="cap-cluster">
              <input type="hidden" name="intent" value="session-move" />
              <input type="hidden" name="sessionId" value={session.id} />
              {(["up", "down"] as const).map((direction) => (
                <button
                  key={direction}
                  type="submit"
                  name="direction"
                  value={direction}
                  disabled={busy || !moves[direction]}
                  aria-label={
                    direction === "up"
                      ? moveName("Up", session.title, "earlier")
                      : moveName("Down", session.title, "later")
                  }
                  className="cap-btn"
                  data-size="sm"
                >
                  {direction === "up" ? "Up" : "Down"}
                </button>
              ))}
            </Form>
          ) : null}
        </div>

        <Stack gap={3}>
          <Sub className="item-title" data-small="">
            Items
          </Sub>
          <SessionItems session={session} busy={busy} />
        </Stack>

        <Disclosure summary="Add an Item" variant="card" size="sm" marker="triangle">
          <AddItemForms session={session} unplaced={unplaced} speakers={speakers} busy={busy} />
        </Disclosure>

        <Disclosure
          summary={<WithSubject label="Edit or Delete Session" subject={session.title} />}
          variant="card"
          size="sm"
          marker="triangle"
        >
          <Stack gap={4}>
            <Stack as={Form} method="post" noValidate gap={4}>
              <input type="hidden" name="intent" value="session-update" />
              <input type="hidden" name="sessionId" value={session.id} />
              <SessionFields session={session} />
              <button type="submit" disabled={busy} className="cap-btn" data-size="sm">
                Save Session
              </button>
            </Stack>
            <ConfirmForm
              intent="session-delete"
              fields={{ sessionId: session.id }}
              confirm={{
                title: `Delete ${session.title}?`,
                body: [
                  "The session and every item in it are removed from the program. Abstracts and speakers stay on their own pages. This cannot be undone.",
                ],
                action: "Delete Session",
              }}
              variant="default"
              disabled={busy}
            >
              Delete Session
            </ConfirmForm>
          </Stack>
        </Disclosure>
      </Stack>
    </Panel>
  );
}

export function ConcurrentSessionForm({
  slot,
  busy,
}: {
  slot: ScheduleSlot<ProgramSessionResolved>;
  busy: boolean;
}) {
  const source = slot.items[0];
  // Sessions run side by side by their times, so one without them has nothing to run beside.
  if (!source?.startsAt || !source.endsAt) return null;
  return (
    <Panel size="sm">
      <Form method="post" className="cap-cluster" data-align="end">
        <input type="hidden" name="intent" value="session-add-concurrent" />
        <input type="hidden" name="sessionId" value={source.id} />
        <div className="cap-grow">
          <TextField
            id={`concurrent-title-${source.id}`}
            label="Add a Concurrent Session"
            name="title"
            type="text"
            required
          />
        </div>
        <div className="cap-grow">
          <TextField id={`concurrent-room-${source.id}`} label="Room" name="location" type="text" />
        </div>
        <button type="submit" disabled={busy} className="cap-btn" data-size="sm">
          Add Track
        </button>
      </Form>
    </Panel>
  );
}
