import { sqliteTable, text, integer, real, unique, index } from "drizzle-orm/sqlite-core";
import { pk, createdAt, updatedAt } from "./schema";

// The Trail: every place the branch has met, and every meeting since 1941. A city carries its coordinates once, so
// the map places it (app/lib/trail.ts projectCity); a meeting with no city is a virtual or skipped one whose host
// is not recorded. A meeting's note is its footnote on the Trail page.
export const trailCity = sqliteTable("trail_city", {
  id: pk(),
  name: text("name").notNull().unique(),
  region: text("region"), // state or country when it is not Texas, e.g. "LA", "Mexico"
  latitude: real("latitude").notNull(),
  longitude: real("longitude").notNull(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const trailMeeting = sqliteTable(
  "trail_meeting",
  {
    id: pk(),
    year: integer("year").notNull(),
    season: text("season", { enum: ["spring", "fall"] }).notNull(),
    cityId: text("city_id").references(() => trailCity.id, { onDelete: "set null" }),
    virtual: integer("virtual", { mode: "boolean" }).notNull().default(false),
    noMeeting: integer("no_meeting", { mode: "boolean" }).notNull().default(false),
    note: text("note"),
    noteHref: text("note_href"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique("uq_trail_meeting").on(t.year, t.season),
    index("ix_trail_meeting_city").on(t.cityId),
  ],
);
