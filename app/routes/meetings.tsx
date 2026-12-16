import { Stack } from "capsomer/react/stack";
import "~/styles/meetings.css";
import { Title } from "capsomer/react/text";
import { redirect } from "react-router";
import { Link } from "capsomer/react/link";
import { Empty } from "capsomer/react/empty";
import type { Route } from "./+types/meetings";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { getDataAccess } from "~/lib/data-access";
import { dateRange } from "~/lib/meeting-display";
import { pastMeetings } from "~/lib/meeting-archive.server";
import { MeetingTable } from "~/components/meeting-table";
import { AbstractsChart } from "~/components/abstracts-chart";
import { abstractMixChart } from "~/lib/meeting-chart";
import { pageHead, siteNameOf } from "~/lib/site-meta";
import { PAGES } from "~/lib/page-names";
import { publicPageHeaders } from "@dustinedwards/site-runtime/edge-cache";

export const headers = () => publicPageHeaders();

export function meta({ matches }: Route.MetaArgs) {
  return pageHead(matches, {
    path: PAGES.meetings.path,
    pageType: "CollectionPage",
    name: PAGES.meetings.name,
    description: `Past meetings of the ${siteNameOf(matches)}, their programs, and their abstract archives.`,
  });
}

const PAST_FILTERS = [
  { key: "", label: "All" },
  { key: "program", label: PAGES.programs.name },
  { key: "abstract-book", label: "Abstract Books" },
] as const;

export async function loader({ context, request }: Route.LoaderArgs) {
  const url = new URL(request.url);
  // The abstract search moved to its own page; an old search address keeps its query there.
  if (["q", "level", "format", "meeting"].some((k) => url.searchParams.has(k))) {
    url.searchParams.delete("has");
    throw redirect(`/abstracts${url.search}`, 301);
  }
  const da = getDataAccess(context.get(cloudflareContext).env);
  const [archive, upcoming, settings, mix] = await Promise.all([
    pastMeetings(da),
    da.editions.listUpcoming(),
    da.settings.get(),
    da.editions.abstractMix(),
  ]);
  // The list kept to the meetings with a program or an abstract book: what /archive/programs and
  // /archive/abstract-books were.
  const has = PAST_FILTERS.find((f) => f.key === url.searchParams.get("has"))?.key ?? "";
  return {
    upcoming,
    has,
    // The chart of accepted abstracts per meeting: off with the setting, and left out when too few meetings have any.
    chart: settings.showArchiveCharts ? abstractMixChart(mix) : null,
    archive: archive.filter((m) =>
      has === "program" ? m.program !== null : has === "abstract-book" ? m.book !== null : true,
    ),
  };
}

export default function Meetings({ loaderData }: Route.ComponentProps) {
  const { upcoming, has, archive, chart } = loaderData;

  const title = (
    <Title as="h1" size={2}>
      {PAGES.meetings.name}
    </Title>
  );

  return (
    <Stack gap={8}>
      {title}

      {upcoming.length > 1 ? (
        <ul className="meetings-later">
          {upcoming.slice(1).map((m) => (
            <li key={m.slug}>
              <strong>{m.name}</strong>
              <span>
                {[dateRange(m.meetingStartsAt, m.meetingEndsAt), m.city ?? ""]
                  .filter((p) => p.length > 0)
                  .join(" · ")}
              </span>
              {m.registration === "open" ? (
                <Link to={`/meetings/${m.slug}/register`} data-no-prefetch>
                  Register<span className="cap-sr-only">{`, ${m.name}`}</span>
                </Link>
              ) : null}
              {m.submission === "open" ? (
                <Link to={`/submit/${m.slug}`}>
                  Submit an abstract<span className="cap-sr-only">{`, ${m.name}`}</span>
                </Link>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}

      <Stack as="section" gap={4} aria-labelledby="past-heading">
        <Title as="h2" id="past-heading" size={4}>
          Past Meetings
        </Title>
        {chart ? (
          <div data-island="chart-drawer">
            <button
              type="button"
              className="cap-btn cap-detail-tab"
              data-cap-detail-open="meetings-chart"
            >
              Chart
            </button>
            <dialog
              className="cap-dialog cap-detail"
              data-cap="detail-panel"
              data-placement="right"
              data-size="lg"
              id="meetings-chart"
              aria-labelledby="meetings-chart-title"
            >
              <div className="cap-dialog-header" data-divider>
                <h2 className="cap-dialog-title cap-sr-only" id="meetings-chart-title">
                  Accepted abstracts at each meeting
                </h2>
              </div>
              <div className="cap-dialog-body cap-detail-body">
                <AbstractsChart chart={chart} />
              </div>
              <button
                type="button"
                className="cap-btn cap-dialog-close"
                data-variant="quiet"
                data-icon-only
                data-cap-part="close"
                aria-label="Close"
              >
                ×
              </button>
            </dialog>
          </div>
        ) : null}
        <nav className="past-filter" aria-label="Show past meetings">
          {PAST_FILTERS.map((f) => (
            <Link
              key={f.key}
              to={f.key ? `/meetings?has=${f.key}#past-heading` : "/meetings#past-heading"}
              aria-current={f.key === has ? "true" : undefined}
            >
              {f.label}
            </Link>
          ))}
        </nav>
        {archive.length === 0 ? (
          <Empty
            kind="nothing-yet"
            title="No past meetings."
            action={<Link to="/trail">Meeting history</Link>}
          />
        ) : (
          <MeetingTable rows={archive} labelledBy="past-heading" />
        )}
      </Stack>
    </Stack>
  );
}
