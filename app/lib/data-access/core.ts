import { logEvent, OWASP_EVENTS } from "@dustinedwards/site-runtime/log";
import type { FieldError } from "../field-errors";
import { OFFICER_AREAS, OFFICER_AREA_NAMES, type OfficerArea } from "../officer-areas";
import { and, eq, inArray } from "drizzle-orm";
import * as schema from "../../db/schema";
import type { DrizzleD1Database } from "drizzle-orm/d1";

export type DB = DrizzleD1Database<typeof schema>;

const errorClass = (name: string, fallback: string) =>
  class extends Error {
    constructor(message = fallback) {
      super(message);
      this.name = name;
    }
  };

export class ForbiddenError extends errorClass("ForbiddenError", "forbidden") {}
export class DeadlinePassedError extends errorClass("DeadlinePassedError", "deadline passed") {}
export class ConflictOfInterestError extends errorClass(
  "ConflictOfInterestError",
  "reviewer has a conflict of interest",
) {}
export class NotFoundError extends errorClass("NotFoundError", "not found") {}

// The one row a write or read returns, else NotFoundError: `return firstOrNotFound(db.update(t).set(v).where(...).returning())`.
export async function firstOrNotFound<T>(rows: Promise<T[]>): Promise<T> {
  const [row] = await rows;
  if (!row) throw new NotFoundError();
  return row;
}

// A public route's read: a missing row is a 404 response, anything else rethrows.
export async function orNotFound<T>(read: Promise<T>): Promise<T> {
  try {
    return await read;
  } catch (error) {
    if (error instanceof NotFoundError) throw new Response("Not found", { status: 404 });
    throw error;
  }
}

// Every refusal of a field that does not parse or is out of bounds is one of these, so each writes one
// `input_validation_fail` line (OWASP's name, site-runtime ./log) as it is made: the words the user is shown, scrubbed
// and cut, never more of the request.
export class ValidationError extends Error {
  constructor(message = "invalid input") {
    super(message);
    this.name = "ValidationError";
    logEvent(
      OWASP_EVENTS.inputValidationFailure,
      { reason: message.slice(0, 120) },
      { level: "warn" },
    );
  }
}

/** A refused form: every field in error at once, so the page can mark each one and list them together. */
export class FieldErrors extends ValidationError {
  readonly fields: FieldError[];
  // Two things wrong with one field are one entry with both sentences, so a summary lists each field once.
  constructor(fields: FieldError[]) {
    super(fields.map((f) => f.text).join(" "));
    this.name = "FieldErrors";
    this.fields = [...new Set(fields.map((f) => f.id))].map((id) => ({
      id,
      text: fields
        .filter((f) => f.id === id)
        .map((f) => f.text)
        .join(" "),
    }));
  }
}

export class AlreadyExistsError extends errorClass("AlreadyExistsError", "already exists") {}

// Actor and authorization helpers. Grants are loaded once per request.
// author is not a role; it is derived from ownership, checked inline where it matters.

type Role = "admin" | "chair" | "reviewer" | "judge";

interface Grant {
  role: Role;
  editionId: string | null; // null = platform-wide
}

// The parts of the admin area an admin can open to a current officer, one tick each (the Branch Officers admin page).
// Settings, email forwards, a meeting's roles and this list itself are the admins' alone; a meeting's reviews, decisions
// and judging are its chairs'.
export { OFFICER_AREAS, OFFICER_AREA_NAMES, type OfficerArea };

/** The areas in a stored or posted list, in OFFICER_AREAS order; a word that is not an area is dropped. */
export function officerAreas(words: readonly string[]): OfficerArea[] {
  return OFFICER_AREAS.filter((area) => words.includes(area));
}

export interface Actor {
  userId: string;
  grants: Grant[];
  /** What a current officer may open; absent or empty for everyone else. An admin needs none. */
  areas?: OfficerArea[];
  /** The test meetings they chair. In those, and nowhere else, a chair also sets up the meeting, its fees and roles. */
  practice?: string[];
}

// `admin` comes from the env's admin list (getActor in ../data-access.ts), never
// from D1: role_grant rows with role "admin", seeded once at sign-up, are read past, so taking an address off the list ends its admin.
export async function loadActor(
  db: DB,
  userId: string,
  { admin }: { admin: boolean },
): Promise<Actor> {
  const rows = await db
    .select({
      role: schema.roleGrant.role,
      editionId: schema.roleGrant.editionId,
      isTest: schema.edition.isTest,
    })
    .from(schema.roleGrant)
    .leftJoin(schema.edition, eq(schema.roleGrant.editionId, schema.edition.id))
    .where(
      and(
        eq(schema.roleGrant.userId, userId),
        eq(schema.roleGrant.status, "active"),
        inArray(schema.roleGrant.role, ["chair", "reviewer", "judge"]),
      ),
    );
  const grants = rows.map(({ role, editionId }) => ({ role, editionId })) as Grant[];
  const practice = rows.flatMap((row) =>
    row.role === "chair" && row.isTest && row.editionId ? [row.editionId] : [],
  );
  if (admin) return { userId, grants: [{ role: "admin", editionId: null }, ...grants], practice };
  // An officer's areas count only while their line is a current officer's; moving or deleting the line ends them.
  const access = await db
    .select({ areas: schema.officerAccess.areas })
    .from(schema.officerAccess)
    .innerJoin(schema.branchOfficer, eq(schema.officerAccess.officerId, schema.branchOfficer.id))
    .where(
      and(eq(schema.officerAccess.userId, userId), eq(schema.branchOfficer.section, "officer")),
    );
  const areas = officerAreas(access.flatMap((row) => row.areas.split(",")));
  return { userId, grants, areas, practice };
}

export function isAdmin(actor: Actor): boolean {
  return actor.grants.some((g) => g.role === "admin" && g.editionId === null);
}

/**
 * An admin, or a current officer an admin gave this area to. Named a meeting, also a chair of it when it is a test
 * meeting, for the two areas that set a meeting up.
 */
export function can(actor: Actor, area: OfficerArea, editionId?: string): boolean {
  if (isAdmin(actor) || (actor.areas ?? []).includes(area)) return true;
  if (area !== "meetings" && area !== "registrations") return false;
  return editionId !== undefined && (actor.practice ?? []).includes(editionId);
}

/** Who gives a meeting's roles: an admin, and in a test meeting its chairs. */
export function givesRoles(actor: Actor, editionId: string): boolean {
  return isAdmin(actor) || (actor.practice ?? []).includes(editionId);
}

/** A current officer with at least one area (an admin is not counted: they are an admin). */
export function isOfficer(actor: Actor): boolean {
  return !isAdmin(actor) && (actor.areas ?? []).length > 0;
}

/** A meeting's registrations, payments, check-in and badges: its chairs, and an officer given Registrations. */
export function runsRegistrations(actor: Actor, editionId: string): boolean {
  return isChair(actor, editionId) || can(actor, "registrations");
}

/** May read a meeting's own row (name, dates, status): its chairs, and an officer who sets up meetings or runs their registrations. */
export function readsMeeting(actor: Actor, editionId: string): boolean {
  return isChair(actor, editionId) || can(actor, "meetings") || can(actor, "registrations");
}

export function isChair(actor: Actor, editionId: string): boolean {
  return (
    isAdmin(actor) || actor.grants.some((g) => g.role === "chair" && g.editionId === editionId)
  );
}

// A chair of some meeting (an admin chairs every meeting, so is counted too).
export function isChairAnywhere(actor: Actor): boolean {
  return isAdmin(actor) || actor.grants.some((g) => g.role === "chair");
}

export function isReviewer(actor: Actor, editionId: string): boolean {
  return actor.grants.some((g) => g.role === "reviewer" && g.editionId === editionId);
}

export function isReviewerAnywhere(actor: Actor): boolean {
  return actor.grants.some((g) => g.role === "reviewer");
}

export function isJudge(actor: Actor, editionId: string): boolean {
  return actor.grants.some((g) => g.role === "judge" && g.editionId === editionId);
}

export function isJudgeAnywhere(actor: Actor): boolean {
  return actor.grants.some((g) => g.role === "judge");
}

/** Typed text trimmed and cut to `max` characters; empty is null. */
export const clipText = (value: string | null | undefined, max: number) =>
  (value ?? "").trim().slice(0, max) || null;

// D1 refuses a LIKE pattern over 50 bytes. likeContains wraps the term in two % and puts a backslash before %, _ and \,
// so a term is cut to 16 UTF-16 units: at most 3 bytes each is the 48 bytes left.
export const clampSearchTerm = (query: string) => {
  const cut = query.trim().slice(0, 16);
  // A pair of UTF-16 units (an emoji, a rare script) is not cut in half: its lone first half would be an invalid pattern.
  return /[\ud800-\udbff]$/.test(cut) ? cut.slice(0, -1) : cut;
};
