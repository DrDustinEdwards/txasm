import { Text, Title } from "capsomer/react/text";
import { Stack } from "capsomer/react/stack";
import { Form, useActionData, useNavigation, useSearchParams } from "react-router";
import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { Empty } from "capsomer/react/empty";
import { Link } from "capsomer/react/link";
import "~/styles/admin-pages.css";
import { AdminAction } from "~/components/admin-action";
import { AdminPage } from "~/components/admin-page";
import { AdminForm } from "~/components/admin-form";
import { AddPanel, FormSection, PanelButton, useAddPanel } from "~/components/form-layout";
import { env } from "cloudflare:workers";
import type { Route } from "./+types/admin.editions.$editionId.program";
import { pageTitle } from "~/lib/site-meta";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { requireChair, requireChairEdition } from "~/lib/auth.server";
import { PublicWaits } from "~/components/public-waits";
import { programDays, publicWaits } from "~/lib/data-access/program-model";
import { can, getDataAccess, type ProgramItemKind } from "~/lib/data-access";
import { renderProgramBook } from "~/lib/program-book";
import { generatePdf, madeFrom } from "~/lib/generated-pdf.server";
import {
  ConcurrentSessionForm,
  SessionCard,
  SessionFields,
} from "~/components/program-builder/sessions";
import { dayKeys, dayLabel, dayRange, NO_DATE, pickDay } from "capsomer/behavior/schedule";
import { Schedule, ScheduleDayNav } from "capsomer/react/schedule";
import { GeneratedFile } from "capsomer/react/generated-file";
import { Status } from "capsomer/react/status";
import { readForm } from "@dustinedwards/site-runtime/body";
import {
  formError,
  FORM_LIMIT,
  optionalId,
  parseInvitation,
  parseTimeOnDay,
} from "~/lib/form.server";
import { MEETING_ZONE } from "~/lib/format";
import { pdfMadeWords } from "~/lib/pdf-words";
import { orderedByHand } from "~/lib/session-clock";
import schedule from "capsomer/schedule.css?url";
import generatedFile from "~/styles/generated-file.css?url";

export const links: Route.LinksFunction = () => [
  { rel: "stylesheet", href: schedule },
  { rel: "stylesheet", href: generatedFile },
];

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Program"));
}

export async function loader({ request, params }: Route.LoaderArgs) {
  const { actor, da, edition } = await requireChairEdition(request, params.editionId);
  // Four independent reads, side by side: one after another, each was a trip to the database the page waited on.
  const [schedule, unplaced, speakerRows, made, source] = await Promise.all([
    da.programSessions.getScheduleForEdition(actor, params.editionId),
    da.programItems.listUnplacedAbstracts(actor, params.editionId),
    da.invitedSpeakers.listForEdition(actor, params.editionId),
    da.documents.getGeneratedForEdition(actor, params.editionId, "program"),
    da.program.getProgramData(actor, params.editionId),
  ]);
  // Anything the printed program shows that is not as it was when the file was made puts the file out of date.
  const stale =
    // A file store that cannot be read leaves the file's freshness unknown: the page opens and says it may be out of date.
    made?.record.generatedAt && !(await madeFrom(env.BOOKS, made.r2Key, source).catch(() => false))
      ? { changedAt: new Date() }
      : {};
  const document = made && {
    id: made.id,
    status: made.status,
    record: { ...made.record, ...stale },
  };
  const speakers = speakerRows.map((s) => ({
    id: s.id,
    name: s.name,
    role: s.role,
    talkTitle: s.talkTitle,
  }));
  return {
    edition,
    waits: publicWaits(edition),
    canSetUp: can(actor, "meetings", params.editionId),
    schedule,
    unplaced,
    speakers,
    document,
  };
}

function parseKind(value: FormDataEntryValue | null): ProgramItemKind | undefined {
  const raw = String(value ?? "").trim();
  return raw ? (raw as ProgramItemKind) : undefined;
}

function parseDay(value: FormDataEntryValue | null): Date | null {
  const raw = String(value ?? "").trim();
  if (!raw) return null;
  const date = new Date(raw);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** A session's fields, the same to add one and to edit one: one date, and Starts and Ends as times on it, in Central. */
const readSession = (form: FormData) => ({
  title: String(form.get("title") ?? ""),
  sessionDate: parseDay(form.get("sessionDate")),
  startsAt: parseTimeOnDay(form.get("sessionDate"), form.get("startsTime")),
  endsAt: parseTimeOnDay(form.get("sessionDate"), form.get("endsTime")),
  location: String(form.get("location") ?? ""),
  moderator: String(form.get("moderator") ?? ""),
  moderatorInvitation: parseInvitation(form.get("moderatorInvitation")),
  moderatorEmail: String(form.get("moderatorEmail") ?? ""),
});

export async function action({ request, params }: Route.ActionArgs) {
  const { actor } = await requireChair(request, params.editionId);
  const da = getDataAccess(env);
  const editionId = params.editionId;
  const form = await readForm(request, FORM_LIMIT);
  const intent = String(form.get("intent") ?? "");

  // Publish the generated program document to public.
  if (intent === "document-publish") {
    try {
      await da.documents.publish(actor, String(form.get("documentId") ?? ""), editionId);
      return { ok: "The program is published." };
    } catch (error) {
      return formError(error);
    }
  }

  // Generate the program PDF only on this explicit intent, never on load. Runs
  // Browser Rendering, so it is its own path with its own error handling.
  if (intent === "document-generate") {
    try {
      const data = await da.program.getProgramData(actor, editionId);
      const result = await generatePdf(env, da, actor, {
        editionId,
        category: "program",
        stem: "program",
        html: renderProgramBook(data),
        origin: new URL(request.url).origin,
        what: "the program",
        source: data,
        fileName: () => `${data.meeting.name} Program.pdf`,
      });
      if (result === "ready") return { ok: "The program PDF is ready." };
      // The detail is in the log, so the chair gets a fixed message.
      return {
        error:
          "The program could not be generated. Try again, and tell the site's owner if it keeps failing.",
      };
    } catch (error) {
      return formError(error);
    }
  }

  try {
    if (intent === "session-create") {
      await da.programSessions.create(actor, { editionId, ...readSession(form) });
      return { ok: "Session added." };
    }

    if (intent === "session-add-concurrent") {
      await da.programSessions.addConcurrentSession(actor, {
        sessionId: String(form.get("sessionId") ?? ""),
        title: String(form.get("title") ?? ""),
        location: String(form.get("location") ?? ""),
      });
      return { ok: "Concurrent session added." };
    }

    if (intent === "session-update") {
      await da.programSessions.update(
        actor,
        String(form.get("sessionId") ?? ""),
        readSession(form),
      );
      return { ok: "Session saved." };
    }

    if (intent === "session-delete") {
      await da.programSessions.remove(actor, String(form.get("sessionId") ?? ""));
      return { ok: "Session removed." };
    }

    if (intent === "session-move") {
      // Swap this session with its neighbor on the day, where the order is the chair's own (orderedByHand).
      const sessionId = String(form.get("sessionId") ?? "");
      const step = form.get("direction") === "up" ? -1 : 1;
      const sessions = await da.programSessions.listForEdition(actor, editionId);
      const day = programDays(sessions)
        .map((d) => d.slots.flatMap((slot) => slot.items))
        .find((own) => own.some((s) => s.id === sessionId));
      const at = day?.findIndex((s) => s.id === sessionId) ?? -1;
      const [moved, neighbor] = [day?.[at], day?.[at + step]];
      if (!moved || !neighbor || !orderedByHand(moved, neighbor)) {
        return { error: "Sessions are listed by their time. Change the time to move this one." };
      }
      const ids = sessions.map((s) =>
        s === moved ? neighbor.id : s === neighbor ? moved.id : s.id,
      );
      await da.programSessions.reorder(actor, editionId, ids);
      return { ok: true };
    }

    if (intent === "item-add-abstract") {
      const abstractId = String(form.get("abstractId") ?? "");
      if (!abstractId) return { error: "Choose an abstract to add." };
      await da.programItems.addAbstract(actor, {
        sessionId: String(form.get("sessionId") ?? ""),
        abstractId,
        kind: parseKind(form.get("kind")),
      });
      return { ok: "Abstract added to the session." };
    }

    if (intent === "item-add-speaker") {
      const speakerId = String(form.get("speakerId") ?? "");
      if (!speakerId) return { error: "Choose a speaker to add." };
      await da.programItems.addSpeakerItem(actor, {
        sessionId: String(form.get("sessionId") ?? ""),
        speakerId,
        kind: parseKind(form.get("kind")),
      });
      return { ok: "Speaker added to the session." };
    }

    if (intent === "item-add-custom") {
      await da.programItems.addCustom(actor, {
        sessionId: String(form.get("sessionId") ?? ""),
        customTitle: String(form.get("customTitle") ?? ""),
        kind: parseKind(form.get("kind")),
        note: String(form.get("note") ?? ""),
      });
      return { ok: "Item added to the session." };
    }

    if (intent === "item-update") {
      await da.programItems.update(actor, String(form.get("itemId") ?? ""), {
        kind: parseKind(form.get("kind")),
        customTitle: String(form.get("customTitle") ?? ""),
        note: String(form.get("note") ?? ""),
        time: optionalId(form.get("time")),
      });
      return { ok: "Item saved." };
    }

    if (intent === "item-delete") {
      await da.programItems.remove(actor, String(form.get("itemId") ?? ""));
      return { ok: "Item removed." };
    }

    if (intent === "item-reorder") {
      // The session's items in their new order, from the list's drag, keys or buttons.
      await da.programItems.reorder(
        actor,
        String(form.get("sessionId") ?? ""),
        form.getAll("order").map(String),
      );
      return { ok: true };
    }
  } catch (error) {
    return formError(error);
  }

  return { error: "Unknown action." };
}

export default function ProgramBuilder({ loaderData }: Route.ComponentProps) {
  const { edition, waits, canSetUp, schedule, unplaced, speakers, document } = loaderData;
  const actionData = useActionData<typeof action>();
  const status = useActionStatus(actionData);
  const add = useAddPanel(actionData, "session-create");
  const navigation = useNavigation();
  const busy = navigation.state === "submitting";
  const [searchParams, setSearchParams] = useSearchParams();

  const dayParam = searchParams.get("day");
  const keys = dayKeys(
    schedule.days,
    dayRange(schedule.meetingStartsAt, schedule.meetingEndsAt, MEETING_ZONE),
    dayParam,
  );
  const selectedDay = pickDay(keys, dayParam);
  const day = schedule.days.find((d) => d.key === selectedDay) ?? null;
  const inOrder = day ? day.slots.flatMap((slot) => slot.items) : [];
  // Which ways a session can be moved by hand.
  const movesOf = (session: (typeof inOrder)[number]) => {
    const at = inOrder.indexOf(session);
    return {
      up: orderedByHand(session, inOrder[at - 1]),
      down: orderedByHand(session, inOrder[at + 1]),
    };
  };

  function selectDay(key: string) {
    const next = new URLSearchParams(searchParams);
    next.set("day", key);
    setSearchParams(next, { replace: true });
  }

  return (
    <AdminPage
      title="Program"
      edition={edition}
      actions={
        selectedDay === null ? null : (
          <PanelButton panel={add} primary>
            Add Session
          </PanelButton>
        )
      }
    >
      <FormStatus status={status} />
      <PublicWaits text={waits} editionId={edition.id} canSetUp={canSetUp} />

      {unplaced.length > 0 ? (
        <Text size="small" tone="muted" data-tour="unplaced">
          {unplaced.length} accepted {unplaced.length === 1 ? "abstract is" : "abstracts are"} not
          placed.
        </Text>
      ) : null}

      <ScheduleDayNav
        days={keys}
        current={selectedDay}
        hrefFor={(key) => `?day=${key}`}
        label="Meeting days"
        noDate="No date"
        renderLink={({ href, children, ...rest }) => (
          <Link to={href} replace preventScrollReset {...rest}>
            {children}
          </Link>
        )}
      >
        <Text as="label" size="small" tone="muted" className="cap-cluster" data-tour="add-day">
          <span>Add Day</span>
          <input
            type="date"
            aria-label="Add a Day"
            value=""
            onChange={(e) => {
              if (e.target.value) selectDay(e.target.value);
            }}
            className="cap-input date-field"
            data-size="sm"
          />
        </Text>
      </ScheduleDayNav>

      {selectedDay === null ? (
        <Empty
          kind="nothing-yet"
          title="No days yet."
          action={
            <AdminAction to={`/admin/editions/${edition.id}/settings`}>
              Set the Meeting Dates
            </AdminAction>
          }
        />
      ) : (
        <Stack gap={7}>
          <Title size={5} className="cap-sr-only">
            {dayLabel(selectedDay, { noDate: "No date" })}
          </Title>
          <AddPanel open={add.open} title="Add a Session to This Day" id="add-session">
            <AdminForm
              intent="session-create"
              submit="Add Session"
              busy="Adding..."
              onCancel={add.hide}
              disabled={busy}
              post={actionData}
            >
              {/* Keyed by day so the date prefill remounts when the tab changes;
                an unkeyed defaultValue would keep the previous day's date. */}
              <FormSection>
                <SessionFields
                  key={selectedDay}
                  defaultDate={selectedDay === NO_DATE ? "" : (selectedDay ?? "")}
                />
              </FormSection>
            </AdminForm>
          </AddPanel>
          {inOrder.length === 0 ? (
            <Empty
              kind="nothing-yet"
              title="Nothing is scheduled on this day yet."
              action={
                add.open ? null : (
                  <button type="button" className="cap-btn" onClick={add.show}>
                    Add a Session
                  </button>
                )
              }
            />
          ) : (
            <Schedule
              zone={MEETING_ZONE}
              days={[day ?? { key: selectedDay, slots: [] }]}
              level={3}
              dayHeadings={false}
              keyOf={(s) => s.id}
              trackOf={(s) => s.location}
              noDate="No date"
              renderItem={(session, level) => (
                <SessionCard
                  session={session}
                  level={level as 4 | 5}
                  moves={movesOf(session)}
                  busy={busy}
                  unplaced={unplaced}
                  speakers={speakers}
                />
              )}
              slotFooter={(slot) => <ConcurrentSessionForm slot={slot} busy={busy} />}
            />
          )}
        </Stack>
      )}

      <GeneratedFile
        title="Program PDF"
        record={document?.record}
        downloadHref={`/admin/editions/${edition.id}/program-document/download`}
        generateLabel="Generate Program PDF"
        regenerateLabel="Regenerate Program PDF"
        downloadLabel="Download Program PDF"
        fields={{ intent: "document-generate" }}
        busy={busy}
        renderForm={({ className, children }) => (
          <Form method="post" className={className}>
            {children}
          </Form>
        )}
        messages={
          document?.record.generatedAt
            ? pdfMadeWords(document.record.generatedAt, "Regenerate it to include them.")
            : undefined
        }
      >
        {document?.record.generatedAt ? (
          document.status === "published" ? (
            <Status tone="ok">Published</Status>
          ) : (
            <span className="cap-cluster">
              <span className="cap-muted">Draft.</span>
              <Form method="post">
                <input type="hidden" name="intent" value="document-publish" />
                <input type="hidden" name="documentId" value={document.id} />
                <button type="submit" disabled={busy} className="cap-btn">
                  Publish
                </button>
              </Form>
            </span>
          )
        ) : null}
      </GeneratedFile>
    </AdminPage>
  );
}
