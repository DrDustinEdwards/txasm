// The program document renderer. Pure: it takes the assembled ProgramBookData
// (from program.getProgramData) and returns one self-contained, print-ready HTML
// document. It imports nothing server-only. Abstract titles and speaker bios are
// already sanitized HTML (em/sup/sub only) and are placed verbatim; every plain
// text field (rooms, moderators, names, talk titles) is escaped.
//

import type {
  ProgramBookData,
  ProgramDay,
  PublicProgramSession,
  SpeakerPublic,
  SponsorPublic,
} from "./data-access";
import { dayLabel, slotLabel, zoneLine } from "capsomer/behavior/schedule";
import { coverArt, pageMark, printBaseStyles } from "./cover";
import { escapeHtml } from "@dustinedwards/site-runtime/html";
import { pagedContent } from "@dustinedwards/site-runtime/print-pdf";
import { PAGED_JS_SCRIPTS } from "./paged";
import { joinParts, MEETING_ZONE } from "./format";
import { formatDate } from "capsomer/behavior/time";
import { dateRange } from "./meeting-display";
import { programKindLabel, speakerRoleLabel } from "./vocab";
import { PAGES } from "./page-names";

// The meeting's times, in Central like the rest of the site; the schedule says so once.

function sessionTimes(session: PublicProgramSession): string {
  return slotLabel(
    session.startsAt?.getTime() ?? null,
    session.endsAt?.getTime() ?? null,
    MEETING_ZONE,
    "",
  );
}

function itemBlock(item: PublicProgramSession["items"][number]): string {
  const kind = `<span class="kind">${escapeHtml(programKindLabel(item.kind))}</span>`;
  let body: string;
  if (item.abstractId) {
    const code = item.abstractCode
      ? `<span class="item-number">${escapeHtml(item.abstractCode)}</span> `
      : "";
    // abstractTitle is stored sanitized HTML; place it verbatim.
    const title = `<span class="item-title">${item.abstractTitle ?? ""}</span>`;
    const author = item.presentingAuthorName
      ? `<span class="item-author"> ${escapeHtml(item.presentingAuthorName)}</span>`
      : "";
    body = `${code}${title}${author}`;
  } else if (item.speakerId) {
    const name = `<span class="item-title">${escapeHtml(item.speakerName ?? "Invited speaker")}</span>`;
    const talk = item.speakerTalkTitle
      ? `<span class="item-author"> ${escapeHtml(item.speakerTalkTitle)}</span>`
      : "";
    body = `${name}${talk}`;
  } else {
    body = `<span class="item-title">${escapeHtml(item.customTitle ?? "")}</span>`;
  }
  const time = item.startsAt
    ? `<span class="item-time">${escapeHtml(formatDate(item.startsAt, { style: "time", zone: MEETING_ZONE }) ?? "")}</span>`
    : "";
  const note = item.note ? `<p class="item-note">${escapeHtml(item.note)}</p>` : "";
  return `<li class="item">${time}${kind}${body}${note}</li>`;
}

function sessionBlock(session: PublicProgramSession): string {
  const meta = joinParts([session.location, sessionTimes(session)]);
  const moderator = session.moderator
    ? `<p class="session-moderator">Moderated by ${escapeHtml(session.moderator)}</p>`
    : "";
  const items =
    session.items.length > 0
      ? `<ul class="items">${session.items.map(itemBlock).join("")}</ul>`
      : `<p class="empty">No items listed.</p>`;
  return `<div class="session">
  <h4 class="session-title">${escapeHtml(session.title)}</h4>
  ${meta ? `<p class="session-meta">${escapeHtml(meta)}</p>` : ""}
  ${moderator}
  ${items}
</div>`;
}

// The most items one session holds and still fits a page: beside other tracks its column is narrow and each item wraps.
const PAGE_ITEMS_ALONE = 16;
const PAGE_ITEMS_IN_TRACKS = 8;

function slotBlock(slot: ProgramDay["slots"][number], first: boolean): string {
  const trackCount = slot.items.length;
  const time = slotLabel(slot.start, slot.end, MEETING_ZONE, "");
  const heading =
    time || trackCount > 1
      ? `<p class="slot-heading">${escapeHtml(time)}${
          trackCount > 1 ? `<span class="slot-tracks"> ${trackCount} parallel tracks</span>` : ""
        }</p>`
      : "";
  // A slot too long for one page is let break, its tracks one under the other. Kept whole, it was pushed past a blank page
  // and its time was left alone above it.
  const long = slot.items.some(
    (s) => s.items.length > (trackCount > 1 ? PAGE_ITEMS_IN_TRACKS : PAGE_ITEMS_ALONE),
  );
  const sessions = slot.items.map(sessionBlock).join("");
  // One session renders full width; several render as side-by-side tracks.
  const body = trackCount > 1 && !long ? `<div class="tracks">${sessions}</div>` : sessions;
  const place = long ? (first ? " slot-long" : " slot-long slot-after") : "";
  return `<section class="slot${place}">${heading}${body}</section>`;
}

function daySection(day: ProgramDay, index: number): string {
  const slots = day.slots.map((slot, i) => slotBlock(slot, i === 0)).join("");
  return `<section class="day${index > 0 ? " day-next" : ""}">
  <h3 class="day-heading">${escapeHtml(dayLabel(day.key, { noDate: "To be scheduled" }))}</h3>
  ${slots}
</section>`;
}

// Page 2, as in the branch's printed programs: who holds each office now.
function officersSection(officers: ProgramBookData["officers"]): string {
  if (officers.length === 0) return "";
  const items = officers
    .map(
      (officer) => `<li class="officer">
    <p class="officer-role">${escapeHtml(officer.role)}</p>
    <p class="officer-name">${escapeHtml(officer.name)}</p>
    ${[officer.affiliation, officer.email]
      .map((line) => (line ? `<p class="officer-line">${escapeHtml(line)}</p>` : ""))
      .join("")}
  </li>`,
    )
    .join("");
  return `<section class="officers">
  ${pageMark()}
  <h2 class="page-title">${PAGES.officers.name}</h2>
  <ul class="officer-list">${items}</ul>
</section>`;
}

function speakersSection(speakers: SpeakerPublic[]): string {
  if (speakers.length === 0) return "";
  const items = speakers
    .map((speaker) => {
      const line = joinParts([
        speaker.role ? speakerRoleLabel(speaker.role) : "",
        speaker.affiliation,
      ]);
      const talk = speaker.talkTitle
        ? `<p class="speaker-talk">${escapeHtml(speaker.talkTitle)}</p>`
        : "";
      // bio is stored sanitized HTML; place it verbatim.
      const bio = speaker.bio ? `<div class="speaker-bio">${speaker.bio}</div>` : "";
      return `<li class="speaker">
    <p class="speaker-name">${escapeHtml(speaker.name)}</p>
    ${line ? `<p class="speaker-line">${escapeHtml(line)}</p>` : ""}
    ${talk}
    ${bio}
  </li>`;
    })
    .join("");
  return `<section class="speakers">
  <h2 class="page-title">Invited Speakers</h2>
  <ul class="speaker-list">${items}</ul>
</section>`;
}

function sponsorsSection(sponsors: SponsorPublic[]): string {
  if (sponsors.length === 0) return "";
  const items = sponsors
    .map((sponsor) => {
      const tier = sponsor.tier
        ? `<span class="sponsor-tier"> ${escapeHtml(sponsor.tier)}</span>`
        : "";
      return `<li class="sponsor"><span class="sponsor-name">${escapeHtml(sponsor.name)}</span>${tier}</li>`;
    })
    .join("");
  return `<section class="sponsors">
  <h2 class="page-title">Sponsors</h2>
  <ul class="sponsor-list">${items}</ul>
</section>`;
}

function titlePage(data: ProgramBookData): string {
  return coverArt({
    meetingName: data.meeting.name,
    dates: dateRange(data.meeting.meetingStartsAt, data.meeting.meetingEndsAt),
    venueName: data.meeting.venueName,
    city: data.meeting.city,
    title: "Program",
  });
}

function printStyles(meetingName: string): string {
  return `
    ${printBaseStyles(meetingName)}
    html { font-family: "Source Serif 4", Georgia, "Times New Roman", serif; color: #111; }
    h1, h2, h3, h4 { font-family: Inter, Arial, sans-serif; color: #111; }

    .doc-note { padding-top: 12pt; font-size: 11pt; color: #555; }

    .page-title { font-size: 18pt; border-bottom: 1px solid #ccc; padding-bottom: 4pt; margin: 0 0 12pt; }

    .day { margin: 0 0 16pt; }
    .day-heading { font-size: 15pt; border-bottom: 2px solid #222; padding-bottom: 3pt; margin: 0 0 10pt; break-after: avoid; }

    .slot { margin: 0 0 12pt; break-inside: avoid; }
    .slot-heading { font-family: Inter, Arial, sans-serif; font-size: 9.5pt; color: #444; margin: 0 0 4pt; }
    .slot-tracks { color: #777; }

    /* Paged.js does not reliably keep a heading with what follows, so each day, and each slot too long for one page,
       starts a page of its own. */
    .day-next, .slot-after { break-before: page; }
    .slot-long, .slot-long .session { break-inside: auto; }
    .tracks { display: flex; gap: 8pt; align-items: stretch; }
    .tracks .session { flex: 1 1 0; }

    .session { border: 1px solid #ccc; border-radius: 3px; padding: 6pt 8pt; margin: 0 0 8pt; break-inside: avoid; }
    .session-title { font-size: 11.5pt; margin: 0 0 2pt; break-after: avoid; }
    .session-meta { font-family: Inter, Arial, sans-serif; font-size: 8.5pt; color: #555; margin: 0 0 2pt; }
    .session-moderator { font-family: Inter, Arial, sans-serif; font-size: 8.5pt; color: #555; margin: 0 0 4pt; font-style: italic; }

    .items { list-style: none; margin: 4pt 0 0; padding: 0; }
    .item { margin: 0 0 4pt; padding: 0 0 4pt; border-bottom: 1px dotted #ddd; break-inside: avoid; }
    .item:last-child { border-bottom: none; }
    .item-time { font-family: Inter, Arial, sans-serif; font-size: 8pt; color: #666; margin-right: 5pt; }
    .kind {
      display: inline-block; margin-right: 5pt; padding: 0 4pt;
      font-family: Inter, Arial, sans-serif; font-size: 7pt; text-transform: uppercase;
      letter-spacing: 0.04em; color: #444; border: 1px solid #bbb; border-radius: 3px;
      vertical-align: middle;
    }
    .item-number { color: #444; font-weight: bold; }
    .item-author { color: #555; }
    .item-note { margin: 2pt 0 0; font-size: 9pt; color: #555; }
    .empty { font-size: 9pt; color: #777; margin: 2pt 0 0; }

    .officers { break-after: page; }
    .officer-list { list-style: none; margin: 0; padding: 0; column-count: 2; column-gap: 12mm; }
    .officer { break-inside: avoid; margin: 0 0 14pt; overflow-wrap: anywhere; }
    .officer p { margin: 0; }
    .officer-role { font-family: Inter, Arial, sans-serif; font-size: 9pt; color: #555; }
    .officer-name { font-size: 11pt; font-weight: bold; }
    .officer-line { font-size: 9.5pt; }

    .speakers { break-before: page; }
    .speaker-list { list-style: none; margin: 0; padding: 0; }
    .speaker { margin: 0 0 10pt; break-inside: avoid; }
    .speaker-name { font-size: 11pt; font-weight: bold; margin: 0; }
    .speaker-line { font-family: Inter, Arial, sans-serif; font-size: 9pt; color: #555; margin: 0 0 2pt; }
    .speaker-talk { font-style: italic; margin: 0 0 2pt; }
    .speaker-bio { font-size: 9.5pt; text-align: justify; }

    .sponsors { break-before: page; }
    .sponsor-list { list-style: none; margin: 0; padding: 0; column-count: 2; column-gap: 12mm; }
    .sponsor { break-inside: avoid; margin: 2pt 0; font-size: 10pt; }
    .sponsor-tier { color: #555; font-size: 9pt; }
  `;
}

function emptyState(data: ProgramBookData): string {
  return `${titlePage(data)}
<section class="empty-program"><p class="doc-note">The schedule has no sessions yet.</p></section>`;
}

export function renderProgramBook(data: ProgramBookData): string {
  const hasSchedule = data.days.some((day) => day.slots.length > 0);
  const firstStart = data.days.flatMap((day) => day.slots).find((slot) => slot.start !== null);
  const zone = firstStart
    ? `<p class="doc-note">${escapeHtml(zoneLine(firstStart.start, MEETING_ZONE))}</p>`
    : "";
  const schedule = hasSchedule ? zone + data.days.map(daySection).join("") : "";
  const body = hasSchedule
    ? `${titlePage(data)}${officersSection(data.officers)}<section class="schedule">${schedule}</section>${speakersSection(
        data.speakers,
      )}${sponsorsSection(data.sponsors)}`
    : emptyState(data);

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escapeHtml(data.meeting.name)} Program</title>
<style>${printStyles(data.meeting.name)}</style>
</head>
<body>
${pagedContent(body)}
${PAGED_JS_SCRIPTS}
</body>
</html>`;
}
