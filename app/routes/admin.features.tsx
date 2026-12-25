import { useState, type ReactNode } from "react";
import { useRouteLoaderData } from "react-router";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { AnchorBar } from "capsomer/react/anchor-bar";
import { FeatureGrid } from "capsomer/react/feature";
import { Link } from "capsomer/react/link";
import { Pill } from "capsomer/react/status";
import { Stack } from "capsomer/react/stack";
import { Text, Title } from "capsomer/react/text";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import type { Route } from "./+types/admin.features";
import { AdminPage } from "~/components/admin-page";
import { requireAdminEntry } from "~/lib/auth.server";
import { FEATURE_SECTIONS, FEATURE_TAGS } from "~/lib/admin-features";
import { navFor, type NavWho } from "~/lib/admin-nav";
import { can, getDataAccess, isChairAnywhere } from "~/lib/data-access";
import { FINISHED_STAGES } from "~/lib/data-access/attention";
import { pageTitle } from "~/lib/site-meta";
import "capsomer/anchor-bar.css";
import "capsomer/chips.css";
import "capsomer/feature-grid.css";
import "~/styles/admin-pages.css";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Features"));
}

// Anyone who may enter the admin area (an admin, an officer with an area, a chair) may read this; it changes nothing.
// A card about one of a meeting's pages links it in the meeting being run now: the soonest real one not finished, else
// the newest.
export async function loader({ request, context }: Route.LoaderArgs) {
  const { actor } = await requireAdminEntry(request);
  const { editions } = getDataAccess(context.get(cloudflareContext).env);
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
  return { meetingId: (running[0] ?? real[0])?.id ?? null };
}

const FILTERS = ["All", ...FEATURE_TAGS] as const;
type Filter = (typeof FILTERS)[number];

// The filter row is Capsomer's chips, one active at a time (a press moves the choice), so it is the chip markup used
// directly: Capsomer's FilterChips wrapper is multi-select. Every card shows until a chip is pressed.
function TagFilter({
  active,
  onChange,
  shown,
  total,
}: {
  active: Filter;
  onChange: (value: Filter) => void;
  shown: number;
  total: number;
}) {
  return (
    <div
      className="cap-chips"
      data-variant="solid"
      role="group"
      aria-label="Filter Features by Who"
    >
      {FILTERS.map((value) => (
        <button
          key={value}
          type="button"
          className="cap-chip"
          aria-pressed={active === value}
          onClick={() => onChange(value)}
        >
          {value}
        </button>
      ))}
      <span className="cap-sr-only" role="status">
        {active === "All"
          ? `Showing all ${total} features`
          : `Showing ${shown} of ${total} features: ${active}`}
      </span>
    </div>
  );
}

/** Where a card leads: a fixed page, or a meeting's page when this person may open it. */
type Lead = (item: (typeof FEATURE_SECTIONS)[number]["items"][number]) => ReactNode;

export default function AdminFeatures({ loaderData }: Route.ComponentProps) {
  const who = useRouteLoaderData<NavWho>("routes/admin.layout");
  const pages = new Map(
    who && loaderData.meetingId
      ? navFor(who, loaderData.meetingId).map((page) => [page.id, page])
      : [],
  );
  const lead: Lead = (item) => {
    const page = item.page ? pages.get(`meeting:${item.page}`) : undefined;
    const to = page?.href ?? item.to;
    return to ? (
      <span className="features-link">
        <Link to={to}>{page?.label ?? item.label}</Link>
      </span>
    ) : null;
  };
  const [active, setActive] = useState<Filter>("All");
  const sections = FEATURE_SECTIONS.map((section) => ({
    ...section,
    items: section.items.filter((item) => active === "All" || item.tag === active),
  })).filter((section) => section.items.length > 0);
  const total = FEATURE_SECTIONS.reduce((sum, section) => sum + section.items.length, 0);
  const shown = sections.reduce((sum, section) => sum + section.items.length, 0);

  return (
    <AdminPage title="Features">
      <TagFilter active={active} onChange={setActive} shown={shown} total={total} />
      <div className="features-layout">
        <aside className="features-aside">
          <AnchorBar
            always
            orientation="vertical"
            label="Sections"
            sections={sections.map((section) => ({ id: section.id, label: section.title }))}
          />
        </aside>
        <Stack gap={8}>
          {sections.map((section) => (
            <section key={section.id} id={section.id} className="features-band">
              <Stack gap={4}>
                <Stack gap={1}>
                  <Title as="h2" size={4}>
                    {section.title}
                  </Title>
                  <Text tone="muted">{section.intro}</Text>
                </Stack>
                <FeatureGrid
                  items={section.items.map((item) => ({
                    id: `${section.id}-${item.name}`,
                    title: item.name,
                    text: (
                      <>
                        {item.text}
                        {lead(item)}
                      </>
                    ),
                    tag: (
                      <Pill variant="tag" glyph={false}>
                        {item.tag}
                      </Pill>
                    ),
                  }))}
                />
              </Stack>
            </section>
          ))}
        </Stack>
      </div>
    </AdminPage>
  );
}
