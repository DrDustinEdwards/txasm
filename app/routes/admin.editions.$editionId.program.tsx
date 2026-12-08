import { Text, Title } from "capsomer/react/text";
import { Stack } from "capsomer/react/stack";
import { Form, useActionData, useNavigation, useSearchParams } from "react-router";
import { Panel } from "capsomer/react/panel";
import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { Empty } from "capsomer/react/empty";
import { Link } from "capsomer/react/link";
import { StaticStatTile, StatTiles } from "capsomer/react/stat-tile";
import "capsomer/stat-tile.css";
import "~/styles/admin-pages.css";
import { AdminAction } from "~/components/admin-action";
import { EditionPageHead } from "~/components/edition-page-head";
import type { Route } from "./+types/admin.editions.$editionId.program";
import { pageTitle } from "~/lib/site-meta";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { requireChair, requireChairEdition } from "~/lib/auth.server";
import { getDataAccess, type ProgramItemKind } from "~/lib/data-access";
import { renderProgramBook } from "~/lib/program-book";
import puppeteer from "@cloudflare/puppeteer";
import { pagedPdf } from "@dustinedwards/site-runtime/print-pdf";
import {
  ConcurrentSessionForm,
  SessionCard,
  SessionFields,
} from "~/components/program-builder/sessions";
import { PDF_MIME_TYPE } from "~/lib/vocab";
import { dayKeys, dayLabel, dayRange, NO_DATE, pickDay } from "capsomer/behavior/schedule";
import { Schedule, ScheduleDayNav } from "capsomer/react/schedule";
import { GeneratedFile } from "capsomer/react/generated-file";
import { Status } from "capsomer/react/status";
import { readForm } from "@dustinedwards/site-runtime/body";
import { formError, FORM_LIMIT, parseDateTime, parseTimeOnDay } from "~/lib/form.server";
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
  const schedule = await da.programSessions.getScheduleForEdition(actor, params.editionId);
  const unplaced = await da.programItems.listUnplacedAbstracts(actor, params.editionId);
  const speakerRows = await da.invitedSpeakers.listForEdition(actor, params.editionId);
  const speakers = speakerRows.map((s) => ({
    id: s.id,
    name: s.name,
    role: s.role,
    talkTitle: s.talkTitle,
  }));
  const document = await da.documents.getGeneratedForEdition(actor, params.editionId, "program");
  return {
    edition,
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
    let generatingId: string;
    try {
      const claim = await da.documents.recordGenerating(actor, {
        editionId,
        category: "program",
      });
      generatingId = claim.id;
    } catch (error) {
      return formError(error);
    }
    try {
      const data = await da.program.getProgramData(actor, editionId);
      const html = renderProgramBook(data);
      const bytes = await pagedPdf(puppeteer, env.BROWSER, html, {
        origin: new URL(request.url).origin,
        what: "the program",
      });

      const stamp = new Date().toISOString().replace(/[:.]/g, "-");
      const r2Key = `editions/${editionId}/program-${stamp}.pdf`;
      const fileName = `${data.meeting.name} Program.pdf`;

      await env.BOOKS.put(r2Key, bytes, {
        httpMetadata: { contentType: PDF_MIME_TYPE },
      });
      await da.documents.recordReady(actor, generatingId, {
        r2Key,
        fileName,
      });
      return { ok: "The program PDF is ready." };
    } catch (error) {
      await da.documents.recordFailed(actor, generatingId);
      // The detail can name internal addresses, so it goes to the log and the chair gets a fixed message.
      console.error("[program] generation failed", error);
      return {
        error:
          "The program could not be generated. Try again, and tell the site's owner if it keeps failing.",
      };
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
  const { edition, schedule, unplaced, speakers, document } = loaderData;
  const actionData = useActionData<typeof action>();
  const status = useActionStatus(actionData);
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

  const allSessions = schedule.days.flatMap((d) => d.slots.flatMap((slot) => slot.items));
  const sessionCount = allSessions.length;
  const itemCount = allSessions.reduce((sum, session) => sum + session.items.length, 0);

  function selectDay(key: string) {
    const next = new URLSearchParams(searchParams);
    next.set("day", key);
    setSearchParams(next, { replace: true });
  }

  return (
    <Stack gap={6}>
      <EditionPageHead
        title="Program"
        edition={edition}
        links={[
          { to: `/admin/editions/${edition.id}/speakers`, label: "Invited speakers" },
          { to: `/admin/editions/${edition.id}/decisions`, label: "Decisions" },
        ]}
      />

      <FormStatus status={status} />

      <div className="tiles-compact">
        <StatTiles label="Program so far" layout="grid">
          <StaticStatTile label="Sessions" figure={sessionCount} />
          <StaticStatTile label="Items scheduled" figure={itemCount} />
          <StaticStatTile
            label="Accepted, not placed"
            figure={unplaced.length}
            tone={unplaced.length > 0 ? "warn" : "ok"}
          />
        </StatTiles>
      </div>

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
          <span>Add day</span>
          <input
            type="date"
            aria-label="Add a day"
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
            <AdminAction
              to={`/admin/editions/${edition.id}`}
              ownerNote="Ask the site owner to set the meeting dates."
            >
              Set the meeting dates
            </AdminAction>
          }
        />
      ) : (
        <Stack gap={7}>
          <Title size={5}>{dayLabel(selectedDay, { noDate: "No date" })}</Title>
          <Schedule
            zone={MEETING_ZONE}
            days={[day ?? { key: selectedDay, slots: [] }]}
            level={3}
            dayHeadings={false}
            keyOf={(s) => s.id}
            trackOf={(s) => s.location}
            noDate="No date"
            empty="Nothing scheduled on this day yet."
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

          <Panel title="Add a session to this day" level={3}>
            <Stack as={Form} method="post" noValidate gap={4}>
              <input type="hidden" name="intent" value="session-create" />
              {/* Keyed by day so the date prefill remounts when the tab changes;
                an unkeyed defaultValue would keep the previous day's date. */}
              <SessionFields
                timesOnDate
                key={selectedDay}
                defaultDate={selectedDay === NO_DATE ? "" : (selectedDay ?? "")}
              />
              <button type="submit" disabled={busy} className="cap-btn" data-variant="primary">
                Add session
              </button>
            </Stack>
          </Panel>
        </Stack>
      )}

      <GeneratedFile
        title="Program document"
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
    </Stack>
  );
}
