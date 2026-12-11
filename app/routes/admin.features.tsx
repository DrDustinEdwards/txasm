import { useState } from "react";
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
import { pageTitle } from "~/lib/site-meta";
import "capsomer/anchor-bar.css";
import "capsomer/chips.css";
import "capsomer/feature-grid.css";
import "~/styles/admin-pages.css";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Features"));
}

// Anyone who may enter the admin area (an admin, an officer with an area, a chair) may read this; it changes nothing.
export async function loader({ request }: Route.LoaderArgs) {
  await requireAdminEntry(request);
  return null;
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

export default function AdminFeatures() {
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
                        {item.to ? (
                          <span className="features-link">
                            <Link to={item.to}>{item.label}</Link>
                          </span>
                        ) : null}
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
