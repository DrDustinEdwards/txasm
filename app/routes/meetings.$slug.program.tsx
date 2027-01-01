import "capsomer/breadcrumb.css";
import { Text, Title } from "capsomer/react/text";
import { Stack } from "capsomer/react/stack";
import { Link, routerRenderLink } from "capsomer/react/link";
import { redirect } from "react-router";
import type { Route } from "./+types/meetings.$slug.program";
import { programHead } from "~/lib/site-meta";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import {
  orNotFound,
  getDataAccess,
  type PublicProgramSession,
  type SpeakerPublic,
  type SponsorPublic,
} from "~/lib/data-access";
import { abstractsArePublic } from "~/lib/data-access/program-model";
import { MEETING_ZONE, joinParts } from "~/lib/format";
import { formatDate } from "capsomer/behavior/time";
import { dateRange, meetingDocs } from "~/lib/meeting-display";
import { programKindLabel, speakerRoleLabel } from "~/lib/vocab";
import { Breadcrumb } from "capsomer/react/breadcrumb";
import { Schedule, ScheduleDayNav, ScheduleSession } from "capsomer/react/schedule";
import { RichText } from "capsomer/react/trusted-html";
import { publicPageHeaders } from "@dustinedwards/site-runtime/edge-cache";
import schedule from "capsomer/schedule.css?url";
import programTrail from "~/styles/program-trail.css?url";
import { isHttpUrl } from "@dustinedwards/site-runtime/url";

export const links: Route.LinksFunction = () => [
  { rel: "stylesheet", href: schedule },
  { rel: "stylesheet", href: programTrail },
];

export const headers = () => publicPageHeaders();

export function meta({ matches, location, loaderData }: Route.MetaArgs) {
  return programHead(
    matches,
    location.pathname,
    loaderData?.edition,
    (loaderData?.program.days.length ?? 0) > 0,
  );
}

export async function loader({ context, params }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext);
  const da = getDataAccess(env);

  const edition = await orNotFound(da.editions.get(params.slug));

  // The archive's documents are read beside the program: a meeting with no built program may still have its printed
  // program or abstract book there, and waiting to ask cost a second trip.
  const [program, documents] = await Promise.all([
    da.programSessions.getPublicProgram(edition.id),
    da.documents.listMeetingDocuments(),
  ]);
  if (!program) throw new Response("Not found", { status: 404 });
  const printed =
    program.days.length === 0
      ? meetingDocs([edition], new Set(), documents)[edition.slug]
      : undefined;
  const archive = [printed?.program, printed?.book].filter((d) => d !== undefined);
  // Nothing built to show (no schedule, speakers or sponsors): the printed program is the program, so go to it, or with
  // none to a past meeting's page.
  const empty =
    program.days.length === 0 && program.speakers.length === 0 && program.sponsors.length === 0;
  const past = edition.status === "complete" || edition.status === "archived";
  // A meeting still ahead stays here and says no program is posted: its page's Program button would otherwise lead back
  // to itself.
  if (empty && (archive[0] || past)) {
    throw redirect(archive[0]?.href ?? `/meetings/${edition.slug}`);
  }
  return {
    slug: edition.slug,
    archive,
    abstractsPublic: abstractsArePublic(edition),
    edition: {
      name: edition.name,
      meetingStartsAt: edition.meetingStartsAt,
      meetingEndsAt: edition.meetingEndsAt,
      venueName: edition.venueName,
      venueAddress: edition.venueAddress,
      city: edition.city,
      // A past meeting's program says each day with its year.
      past,
    },
    program,
  };
}

const TIME = {
  style: "time",
  get zone() {
    return MEETING_ZONE;
  },
} as const;
// A talk, poster or "other" says nothing as a label; the label is for the kinds that inform.
const PLAIN_KINDS = new Set(["talk", "poster", "other"]);

function ProgramItemView({ item }: { item: PublicProgramSession["items"][number] }) {
  const time = item.startsAt ? formatDate(item.startsAt, TIME) : null;
  const label = PLAIN_KINDS.has(item.kind) ? null : programKindLabel(item.kind);
  return (
    <li className="pt-item" data-timed={time ? "" : undefined}>
      {time ? <span className="pt-time">{time}</span> : null}
      <div className="pt-what">
        {label ? <span className="pt-kind">{label}</span> : null}
        <ProgramItemLine item={item} />
        {item.note ? <span className="pt-note">{item.note}</span> : null}
      </div>
    </li>
  );
}

function ProgramItemLine({ item }: { item: PublicProgramSession["items"][number] }) {
  if (item.abstractId) {
    return (
      <span className="pt-line">
        <RichText as="span" className="pt-title" html={item.abstractTitle} fallback="Abstract" />
        {item.presentingAuthorName ? (
          <span className="pt-who">{item.presentingAuthorName}</span>
        ) : null}
      </span>
    );
  }
  if (item.speakerId) {
    return (
      <span className="pt-line">
        <strong className="pt-title">{item.speakerName ?? "Invited speaker"}</strong>
        {item.speakerTalkTitle ? <span className="pt-who">{item.speakerTalkTitle}</span> : null}
      </span>
    );
  }
  // An item whose abstract or speaker was removed keeps its slot and shows its kind.
  return (
    <span className="pt-line">
      <strong className="pt-title">{item.customTitle ?? programKindLabel(item.kind)}</strong>
    </span>
  );
}

function SessionBlock({ session, level }: { session: PublicProgramSession; level: 3 | 4 | 5 }) {
  return (
    <ScheduleSession
      title={session.title}
      level={level}
      meta={session.moderator ? <p>Moderated by {session.moderator}</p> : undefined}
    >
      {session.items.length === 0 ? (
        <Text size="small" tone="muted">
          No items.
        </Text>
      ) : (
        <ol className="pt-items">
          {session.items.map((item) => (
            <ProgramItemView key={item.id} item={item} />
          ))}
        </ol>
      )}
    </ScheduleSession>
  );
}

function SpeakerList({ speakers }: { speakers: SpeakerPublic[] }) {
  return (
    <section className="pt-section" aria-labelledby="speakers-h">
      <Title as="h2" id="speakers-h" size={4}>
        Invited Speakers
      </Title>
      <ul className="pt-speakers">
        {speakers.map((speaker) => {
          const meta = [
            speaker.role ? speakerRoleLabel(speaker.role) : "",
            speaker.affiliation ?? "",
          ]
            .filter((part) => part.length > 0)
            .join(", ");
          return (
            <li key={speaker.id}>
              <h3 className="pt-speaker-name">{speaker.name}</h3>
              {meta ? <p className="pt-speaker-meta">{meta}</p> : null}
              {speaker.talkTitle ? <p className="pt-speaker-talk">{speaker.talkTitle}</p> : null}
              <RichText className="cap-text pt-speaker-bio" data-size="small" html={speaker.bio} />
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function SponsorList({ sponsors }: { sponsors: SponsorPublic[] }) {
  // Tiers in the order they first appear; sponsors with no tier close the list.
  const tiers = new Map<string, SponsorPublic[]>();
  for (const sponsor of sponsors) {
    const key = sponsor.tier ?? "";
    tiers.set(key, [...(tiers.get(key) ?? []), sponsor]);
  }
  const groups = [...tiers].sort(([a], [b]) => (a === "" ? 1 : 0) - (b === "" ? 1 : 0));
  return (
    <section className="pt-section" aria-labelledby="sponsors-h">
      <Title as="h2" id="sponsors-h" size={4}>
        Sponsors
      </Title>
      <dl className="pt-sponsors">
        {groups.map(([tier, list]) => (
          <div key={tier}>
            <dt>{tier || "Also supporting"}</dt>
            <dd>
              <ul>
                {list.map((sponsor) => (
                  <li key={sponsor.id}>
                    {isHttpUrl(sponsor.url) ? (
                      <a href={sponsor.url}>{sponsor.name}</a>
                    ) : (
                      sponsor.name
                    )}
                  </li>
                ))}
              </ul>
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

export default function PublicProgram({ loaderData }: Route.ComponentProps) {
  const { edition, program, slug, archive, abstractsPublic } = loaderData;
  const dateLine = dateRange(edition.meetingStartsAt, edition.meetingEndsAt);
  const venueLine = joinParts([edition.venueName, edition.city]);
  const hasProgram = program.days.length > 0;

  return (
    <Stack gap={6}>
      <Breadcrumb
        renderLink={routerRenderLink}
        items={[
          { label: "Home", href: "/" },
          { label: "Meetings", href: "/meetings" },
          { label: edition.name, href: `/meetings/${slug}` },
          { label: "Program" },
        ]}
      />
      <Stack as="header" gap={3}>
        <Title as="h1" size={2}>
          {edition.name} Program
        </Title>
        <p className="cap-muted">{[dateLine, venueLine].filter(Boolean).join(" · ")}</p>
        {hasProgram && program.speakers.length + program.sponsors.length > 0 ? (
          <nav aria-label="On this page" className="page-jump">
            {program.speakers.length > 0 ? <a href="#speakers-h">Invited Speakers</a> : null}
            {program.sponsors.length > 0 ? <a href="#sponsors-h">Sponsors</a> : null}
          </nav>
        ) : null}
      </Stack>

      {!hasProgram ? (
        <Stack gap={3} as="section" aria-label="Program documents">
          {archive.length === 0 ? <p>No program posted.</p> : null}
          {archive.length > 0 || abstractsPublic ? (
            <ul className="pt-archive">
              {archive.map((a) => (
                <li key={a.href}>
                  <Link to={a.href}>{a.label}</Link>
                </li>
              ))}
              {abstractsPublic ? (
                <li>
                  <Link to={`/meetings/${slug}/abstracts`}>Abstracts</Link>
                </li>
              ) : null}
            </ul>
          ) : null}
        </Stack>
      ) : (
        <Stack gap={6}>
          {program.days.length > 1 ? (
            <ScheduleDayNav
              days={program.days.map((d) => d.key)}
              current={null}
              hrefFor={(key) => `#day-${key}`}
              label="Meeting days"
              noDate="To be scheduled"
              year={edition.past}
            />
          ) : null}
          <Schedule
            days={program.days}
            zone={MEETING_ZONE}
            idPrefix="day-"
            year={edition.past}
            keyOf={(s) => s.id}
            trackOf={(s) => s.location}
            noDate="To be scheduled"
            renderItem={(session, level) => (
              <SessionBlock session={session} level={level as 3 | 4 | 5} />
            )}
          />
        </Stack>
      )}

      {program.speakers.length > 0 ? <SpeakerList speakers={program.speakers} /> : null}

      {program.sponsors.length > 0 ? <SponsorList sponsors={program.sponsors} /> : null}
    </Stack>
  );
}
