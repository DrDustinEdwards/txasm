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
import type { Route } from "./+types/admin.editions.$editionId.program";
import { pageTitle } from "~/lib/site-meta";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { requireChair, requireChairEdition } from "~/lib/auth.server";
import { PublicWaits } from "~/components/public-waits";
import { publicWaits } from "~/lib/data-access/program-model";
import { can, getDataAccess, type ProgramItemKind } from "~/lib/data-access";
import { renderProgramBook } from "~/lib/program-book";
import { generatePdf } from "~/lib/generated-pdf.server";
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
  parseDateTime,
  parseInvitation,
  parseTimeOnDay,
} from "~/lib/form.server";
import { MEETING_ZONE } from "~/lib/format";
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
  const [schedule, unplaced, speakerRows, document] = await Promise.all([
    da.programSessions.getScheduleForEdition(actor, params.editionId),
    da.programItems.listUnplacedAbstracts(actor, params.editionId),
    da.invitedSpeakers.listForEdition(actor, params.editionId),
    da.documents.getGeneratedForEdition(actor, params.editionId, "program"),
  ]);
  const speakers = speakerRows.map((s) => ({
    id: s.id,
    name: s.name,
    role: s.role,
    talkTitle: s.talkTitle,
  }));
  return {
    edition,
    waits: publicWaits(edition),
    canSetUp: can(actor, "meetings"),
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

export async function action({ request, context, params }: Route.ActionArgs) {
  const { actor } = await requireChair(request, params.editionId);
  const { env } = context.get(cloudflareContext);
  const da = getDataAccess(env);
  const editionId = params.editionId;
  const form = await readForm(request, FORM_LIMIT);
  const intent = String(form.get("intent") ?? "");

  // Publish the generated program document to public.
  if (intent === "document-publish") {
    try {
      await da.documents.publish(actor, String(form.get("documentId") ?? ""));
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
      await da.programSessions.create(actor, {
        editionId,
        title: String(form.get("title") ?? ""),
        sessionDate: parseDay(form.get("sessionDate")),
        // The date is typed once; Starts and Ends are times on it, in Central.
        startsAt: parseTimeOnDay(form.get("sessionDate"), form.get("startsTime")),
        endsAt: parseTimeOnDay(form.get("sessionDate"), form.get("endsTime")),
        location: String(form.get("location") ?? ""),
        moderator: String(form.get("moderator") ?? ""),
        moderatorInvitation: parseInvitation(form.get("moderatorInvitation")),
      });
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
      await da.programSessions.update(actor, String(form.get("sessionId") ?? ""), {
        title: String(form.get("title") ?? ""),
        sessionDate: parseDay(form.get("sessionDate")),
        startsAt: parseDateTime(form.get("startsAt")),
        endsAt: parseDateTime(form.get("endsAt")),
        location: String(form.get("location") ?? ""),
        moderator: String(form.get("moderator") ?? ""),
        moderatorInvitation: parseInvitation(form.get("moderatorInvitation")),
      });
      return { ok: "Session saved." };
    }

    if (intent === "session-delete") {
      await da.programSessions.remove(actor, String(form.get("sessionId") ?? ""));
      return { ok: "Session removed." };
    }

    if (intent === "session-move") {
      // Reorder within the day: swap this session with its day neighbor in the
      // display order, then persist through the edition-wide sort order.
      const sessionId = String(form.get("sessionId") ?? "");
      const direction = String(form.get("direction") ?? "");
      const schedule = await da.programSessions.getScheduleForEdition(actor, editionId);
      const day = schedule.days.find((d) =>
        d.slots.some((slot) => slot.items.some((s) => s.id === sessionId)),
      );
      const dayOrder = day ? day.slots.flatMap((slot) => slot.items).map((s) => s.id) : [];
      const idx = dayOrder.indexOf(sessionId);
      const swap = direction === "up" ? idx - 1 : idx + 1;
      if (idx !== -1 && swap >= 0 && swap < dayOrder.length) {
        const neighborId = dayOrder[swap];
        const all = await da.programSessions.listForEdition(actor, editionId);
        const ids = all.map((s) => s.id);
        const i = ids.indexOf(sessionId);
        const j = ids.indexOf(neighborId);
        if (i !== -1 && j !== -1) {
          [ids[i], ids[j]] = [ids[j], ids[i]];
          await da.programSessions.reorder(actor, editionId, ids);
        }
      }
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
        startsAt: parseDateTime(form.get("startsAt")),
      });
      return { ok: "Item added to the session." };
    }

    if (intent === "item-update") {
      await da.programItems.update(actor, String(form.get("itemId") ?? ""), {
        kind: parseKind(form.get("kind")),
        customTitle: String(form.get("customTitle") ?? ""),
        note: String(form.get("note") ?? ""),
        startsAt: parseDateTime(form.get("startsAt")),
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
  const flatOrder = day ? day.slots.flatMap((slot) => slot.items).map((s) => s.id) : [];
  const flatIndexOf = (id: string) => flatOrder.indexOf(id);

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
        <Text size="small" tone="muted">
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
        <Text as="label" size="small" tone="muted" className="cap-cluster">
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
            <AdminAction to={`/admin/editions/${edition.id}`}>Set the Meeting Dates</AdminAction>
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
                  timesOnDate
                  key={selectedDay}
                  defaultDate={selectedDay === NO_DATE ? "" : (selectedDay ?? "")}
                />
              </FormSection>
            </AdminForm>
          </AddPanel>
          {flatOrder.length === 0 ? (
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
                  dayIndex={flatIndexOf(session.id)}
                  dayCount={flatOrder.length}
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
        title="Program Document"
        record={document?.record}
        downloadHref={`/admin/editions/${edition.id}/program-document/download`}
        generateLabel="Generate program PDF"
        regenerateLabel="Regenerate program PDF"
        fields={{ intent: "document-generate" }}
        busy={busy}
        renderForm={({ className, children }) => (
          <Form method="post" className={className}>
            {children}
          </Form>
        )}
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
