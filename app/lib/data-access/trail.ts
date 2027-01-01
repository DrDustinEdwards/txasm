import { and, asc, desc, eq, ne } from "drizzle-orm";
import { isHttpUrl } from "@dustinedwards/site-runtime/url";
import * as schema from "../../db/schema";
import {
  type Actor,
  type DB,
  AlreadyExistsError,
  ForbiddenError,
  can,
  firstOrNotFound,
  ValidationError,
} from "./core";
import { heldEditionMeetings, withEditionPlaces } from "../trail";
import { EDITION_YEAR_MIN, SEASONS, type Season } from "../vocab";
import { realMeeting } from "./real-only";

export interface TrailCityInput {
  name: string;
  region?: string | null;
  latitude: number;
  longitude: number;
}

export interface TrailMeetingInput {
  year: number;
  season: Season;
  cityId?: string | null;
  virtual?: boolean;
  noMeeting?: boolean;
  note?: string | null;
  noteHref?: string | null;
}

const clean = (value: string | null | undefined): string | null => {
  const v = (value ?? "").trim();
  return v.length > 0 ? v : null;
};

function validateCity(input: TrailCityInput) {
  const name = clean(input.name);
  if (!name) throw new ValidationError("City name is required.");
  const { latitude, longitude } = input;
  if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90) {
    throw new ValidationError("Latitude is a number from -90 to 90 (Austin is 30.2672).");
  }
  if (!Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
    throw new ValidationError("Longitude is a number from -180 to 180 (Austin is -97.7431).");
  }
  return { name, region: clean(input.region), latitude, longitude };
}

function validateMeeting(input: TrailMeetingInput) {
  if (!Number.isInteger(input.year) || input.year < EDITION_YEAR_MIN || input.year > 2100) {
    throw new ValidationError(`Year is a four-digit year from ${EDITION_YEAR_MIN}.`);
  }
  if (!SEASONS.includes(input.season)) throw new ValidationError("Choose spring or fall.");
  const noteHref = clean(input.noteHref);
  if (noteHref && !isHttpUrl(noteHref)) {
    throw new ValidationError("The note link starts with http:// or https://.");
  }
  const noMeeting = Boolean(input.noMeeting);
  return {
    year: input.year,
    season: input.season,
    cityId: noMeeting ? null : clean(input.cityId),
    virtual: noMeeting ? false : Boolean(input.virtual),
    noMeeting,
    note: clean(input.note),
    noteHref: clean(input.note) ? noteHref : null,
  };
}

// How a place reads on the page: "New Orleans, LA"; a Texas city is its name alone.
const cityLabel = (city: { name: string; region: string | null }) =>
  city.region ? `${city.name}, ${city.region}` : city.name;

const CITY_TAKEN = "A city with this name is already on the Trail.";
const MEETING_TAKEN = "The Trail already has a meeting for this season and year.";

export function createTrail(db: DB) {
  async function storedMeetings() {
    return (
      db
        .select({
          id: schema.trailMeeting.id,
          year: schema.trailMeeting.year,
          season: schema.trailMeeting.season,
          cityId: schema.trailMeeting.cityId,
          virtual: schema.trailMeeting.virtual,
          noMeeting: schema.trailMeeting.noMeeting,
          note: schema.trailMeeting.note,
          noteHref: schema.trailMeeting.noteHref,
          cityName: schema.trailCity.name,
          cityRegion: schema.trailCity.region,
        })
        .from(schema.trailMeeting)
        .leftJoin(schema.trailCity, eq(schema.trailMeeting.cityId, schema.trailCity.id))
        // Newest first; within a year the fall meeting comes before the spring one.
        .orderBy(desc(schema.trailMeeting.year), asc(schema.trailMeeting.season))
    );
  }

  // The trail's own rows, each placed where its edition says when there is one, then the held meetings of the editions
  // that have no row of theirs (lib/trail.ts).
  async function meetings() {
    const [stored, cityRows, editions] = await Promise.all([
      storedMeetings(),
      cities(),
      db
        .select({
          id: schema.edition.id,
          year: schema.edition.year,
          season: schema.edition.season,
          status: schema.edition.status,
          city: schema.edition.city,
          meetingStartsAt: schema.edition.meetingStartsAt,
          meetingEndsAt: schema.edition.meetingEndsAt,
        })
        .from(schema.edition)
        .where(realMeeting),
    ]);
    const derived = heldEditionMeetings(editions, stored, cityRows, new Date());
    // Newest first; within a year the fall meeting comes before the spring one.
    return [...withEditionPlaces(stored, editions, cityRows), ...derived].sort(
      (a, b) => b.year - a.year || (a.season < b.season ? -1 : a.season > b.season ? 1 : 0),
    );
  }

  const cities = () => db.select().from(schema.trailCity).orderBy(asc(schema.trailCity.name));

  return {
    /** Public: the meetings held online, as "<season>-<year>": the Trail's record, which the Meetings page reads too. */
    async virtualMeetings(): Promise<Set<string>> {
      const rows = await db
        .select({ year: schema.trailMeeting.year, season: schema.trailMeeting.season })
        .from(schema.trailMeeting)
        .where(eq(schema.trailMeeting.virtual, true));
      return new Set(rows.map((r) => `${r.season}-${r.year}`));
    },

    // Public: the Trail page and its map.
    // `stored` is the trail's own rows as saved, with nothing read from editions: what the admin edits.
    async getPage({ stored = false }: { stored?: boolean } = {}) {
      const [cityRows, meetingRows] = await Promise.all([
        cities(),
        stored ? storedMeetings() : meetings(),
      ]);
      return {
        meetings: meetingRows.map((m) => ({
          ...m,
          place: m.cityName ? cityLabel({ name: m.cityName, region: m.cityRegion }) : null,
        })),
        cities: cityRows
          .map((c) => ({
            ...c,
            label: cityLabel(c),
            // Meetings that were held there (a virtual meeting named for a host city counts as that city's year).
            meetings: meetingRows
              .filter((m) => m.cityId === c.id)
              .map((m) => ({ year: m.year, season: m.season })),
          }))
          .filter((c) => c.meetings.length > 0),
        allCities: cityRows,
      };
    },

    async createCity(actor: Actor, input: TrailCityInput) {
      if (!can(actor, "content")) throw new ForbiddenError();
      const values = validateCity(input);
      const [existing] = await db
        .select({ id: schema.trailCity.id })
        .from(schema.trailCity)
        .where(eq(schema.trailCity.name, values.name));
      if (existing) throw new AlreadyExistsError(CITY_TAKEN);
      const [created] = await db.insert(schema.trailCity).values(values).returning();
      return created;
    },

    async updateCity(actor: Actor, id: string, input: TrailCityInput) {
      if (!can(actor, "content")) throw new ForbiddenError();
      const values = validateCity(input);
      const [taken] = await db
        .select({ id: schema.trailCity.id })
        .from(schema.trailCity)
        .where(and(eq(schema.trailCity.name, values.name), ne(schema.trailCity.id, id)));
      if (taken) throw new AlreadyExistsError(CITY_TAKEN);
      return firstOrNotFound(
        db.update(schema.trailCity).set(values).where(eq(schema.trailCity.id, id)).returning(),
      );
    },

    // A city that still hosts a meeting stays: removing it would blank those meetings' places.
    async removeCity(actor: Actor, id: string) {
      if (!can(actor, "content")) throw new ForbiddenError();
      const [used] = await db
        .select({ id: schema.trailMeeting.id })
        .from(schema.trailMeeting)
        .where(eq(schema.trailMeeting.cityId, id))
        .limit(1);
      if (used)
        throw new ValidationError("A meeting still uses this city. Change that meeting first.");
      await db.delete(schema.trailCity).where(eq(schema.trailCity.id, id));
      return { id };
    },

    async createMeeting(actor: Actor, input: TrailMeetingInput) {
      if (!can(actor, "content")) throw new ForbiddenError();
      const values = validateMeeting(input);
      const [existing] = await db
        .select({ id: schema.trailMeeting.id })
        .from(schema.trailMeeting)
        .where(
          and(
            eq(schema.trailMeeting.year, values.year),
            eq(schema.trailMeeting.season, values.season),
          ),
        );
      if (existing) throw new AlreadyExistsError(MEETING_TAKEN);
      const [created] = await db.insert(schema.trailMeeting).values(values).returning();
      return created;
    },

    async updateMeeting(actor: Actor, id: string, input: TrailMeetingInput) {
      if (!can(actor, "content")) throw new ForbiddenError();
      const values = validateMeeting(input);
      const [taken] = await db
        .select({ id: schema.trailMeeting.id })
        .from(schema.trailMeeting)
        .where(
          and(
            eq(schema.trailMeeting.year, values.year),
            eq(schema.trailMeeting.season, values.season),
            ne(schema.trailMeeting.id, id),
          ),
        );
      if (taken) throw new AlreadyExistsError(MEETING_TAKEN);
      return firstOrNotFound(
        db
          .update(schema.trailMeeting)
          .set(values)
          .where(eq(schema.trailMeeting.id, id))
          .returning(),
      );
    },

    async removeMeeting(actor: Actor, id: string) {
      if (!can(actor, "content")) throw new ForbiddenError();
      await db.delete(schema.trailMeeting).where(eq(schema.trailMeeting.id, id));
      return { id };
    },
  };
}
