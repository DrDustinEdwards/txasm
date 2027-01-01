// The admin API: the one door txasm Admin (the admin MCP server in mcp/) reaches the site through. site-runtime's
// operatorResponse runs it: POST {tool, args} with Authorization: Bearer ADMIN_OPERATOR_TOKEN, GET lists the tools, 30
// calls a minute, a 4 KiB body. Its own secret, never the OPERATOR_TOKEN Capsid holds, so Capsid's backups cannot reach a
// person's record and this door cannot be used for anything else.
//
// Every tool acts as the site's main admin (the account of ADMIN_EMAIL), read on every call through getActor, so the
// data layer's own checks run as they do for the admin pages: nothing here decides who may do what. A tool that
// changes something takes dry_run and says what it would do; the MCP server asks for a confirmation in between.

import { SITE_HOST } from "~/lib/site-meta";
import { rateLimiterOf } from "./bindings.server";
import { purgeViaRenderer } from "@dustinedwards/site-runtime/edge-cache";
import { OperatorError, operatorResponse } from "@dustinedwards/site-runtime/operator";
import { getDataAccess, getMainAdminActor, type Actor, type DataAccess } from "./data-access";
import { ForbiddenError, NotFoundError, ValidationError } from "./data-access/core";
import { emailPresenterTimes, presenterTimes } from "./outreach.server";

type Args = Record<string, unknown>;
type Tool = { description: string; run: (args: Args) => Promise<unknown> };
type Purge = (why: string) => Promise<unknown>;

/** The account the tools act as: ADMIN_EMAIL's, with its grants read now. Unset or never signed in: nothing runs. */
async function adminActor(env: Env): Promise<Actor> {
  if (!(env.ADMIN_EMAIL ?? "").trim()) {
    throw new OperatorError("ADMIN_EMAIL is not set, so there is no admin to act as.");
  }
  const actor = await getMainAdminActor(env);
  if (!actor) throw new OperatorError(`The admin has not signed in to ${SITE_HOST} yet.`);
  return actor;
}

const text = (args: Args, key: string, max = 200): string => {
  const value = args[key];
  if (typeof value !== "string" || !value.trim()) throw new OperatorError(`Give ${key}.`);
  if (value.length > max) throw new OperatorError(`${key} is over ${max} characters.`);
  return value.trim();
};
const flag = (args: Args, key: string): boolean => {
  const value = args[key] ?? false;
  if (typeof value !== "boolean") throw new OperatorError(`${key} is true or false.`);
  return value;
};

/** A meeting by its slug (fall-2026) or its id, as an admin sees it. */
async function meetingOf(da: DataAccess, actor: Actor, ref: string) {
  const meetings = await da.editions.list(actor);
  const found = meetings.find((m) => m.slug === ref || m.id === ref);
  if (!found) throw new OperatorError(`No meeting ${ref}. Use list_meetings for the slugs.`);
  return found;
}

/** The data layer's refusals, said as the admin pages say them; anything else stays a 500 with a reference. */
async function plainly<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof ValidationError || error instanceof NotFoundError) {
      throw new OperatorError(error.message);
    }
    if (error instanceof ForbiddenError) throw new OperatorError("The admin may not do that.");
    throw error;
  }
}

function adminTools(env: Env, purge: Purge): Record<string, Tool> {
  const da = getDataAccess(env);
  const tool =
    (run: (actor: Actor, args: Args) => Promise<unknown>) =>
    async (args: Args): Promise<unknown> =>
      plainly(async () => run(await adminActor(env), args));
  // A tool that changes what the public pages show: once it has really run (not a dry_run), the stored pages are
  // purged, as an admin page's write does (the gateway purges only paths under /admin, never /api/admin). The answer
  // says whether the purge went through, so a caller knows when the public pages may still show the old text.
  const writes = (name: string, run: (actor: Actor, args: Args) => Promise<object>) =>
    tool(async (actor, args) => {
      const result = await run(actor, args);
      if (flag(args, "dry_run")) return result;
      return { ...result, purged: (await purge(`admin api ${name}`)) === true };
    });
  return {
    whats_next: {
      description:
        "What waits on the admin now: each unfinished meeting's balances, refunds, unassigned and overdue reviews, and undecided abstracts; contact messages; unlinked names; and the membership list's lines still waiting.",
      run: tool(async (actor) => {
        const [attention, unlinkedNames, memberList] = await Promise.all([
          da.attention.home(actor),
          da.people.countUnlinkedNames(actor),
          da.memberList.memberListSummary(actor),
        ]);
        return { ...attention, unlinkedNames, memberList };
      }),
    },
    list_meetings: {
      description: "Every meeting: slug, name, stage, dates, and place.",
      run: tool(async (actor) =>
        (await da.editions.list(actor)).map((m) => ({
          slug: m.slug,
          name: m.name,
          status: m.status,
          meetingStartsAt: m.meetingStartsAt,
          meetingEndsAt: m.meetingEndsAt,
          venueName: m.venueName,
          city: m.city,
        })),
      ),
    },
    read_meeting: {
      description:
        "One meeting by slug: its stage, dates, deadlines and windows, its abstracts by status, and its reviews sent of assigned.",
      run: tool(async (actor, args) => {
        const meeting = await meetingOf(da, actor, text(args, "meeting", 80));
        const [edition, figures] = await Promise.all([
          da.editions.getById(actor, meeting.id),
          da.attention.meetingFigures(actor, meeting.id),
        ]);
        return { ...edition, ...figures };
      }),
    },
    find_people: {
      description:
        "People on file whose name matches the query (at most 25): id, name, institution (the school on their record), otherSchools (any others they are or were at). For checking a review name.",
      run: tool(async (actor, args) =>
        (await da.people.list(actor, text(args, "query", 100), 25)).map((p) => ({
          id: p.id,
          name: p.displayName,
          institution: p.institution,
          // The schools they are or were at besides it, there-now ones first.
          otherSchools: p.otherSchools,
        })),
      ),
    },
    names_to_review: {
      description:
        "The names that need a person's eye, from the officer list, the abstracts' authors, and the membership list: each group's reason, names, and institutions.",
      run: tool(async (actor) => {
        const review = await da.people.listToReview(actor);
        return {
          officers: review.officers.suggestions,
          authors: review.authors.suggestions,
          members: review.members.suggestions,
        };
      }),
    },
    load_member_list: {
      description:
        "Loads the membership list's waiting lines: each joins the person its address is on file for, then the person whose name and school fit, or a new person; a name at another school waits for review. dry_run counts and writes nothing.",
      run: writes("load_member_list", async (actor, args) =>
        da.memberList.loadMemberList(actor, { dryRun: flag(args, "dry_run") }),
      ),
    },
    same_person: {
      description:
        "Says a membership list name waiting for review is the person on file (person_id, from find_people): its lines join them and its addresses are filed. dry_run names the person and changes nothing.",
      run: writes("same_person", async (actor, args) => {
        const name = text(args, "name");
        const personId = text(args, "person_id", 80);
        if (flag(args, "dry_run")) {
          const person = await da.people.get(actor, personId);
          return {
            wouldJoin: name,
            to: { id: personId, name: person.person.displayName },
          };
        }
        return {
          linkedLines: await da.memberList.linkMemberListPeople(actor, name, personId),
        };
      }),
    },
    add_school: {
      description:
        "Adds a school a person is or was at (person_id from find_people), with optional first_year and last_year; no last year means there now. With current true it becomes the school on their record (also when it is already listed as another) and the old one is kept as another. Matching reads every school. dry_run names the person and changes nothing.",
      run: writes("add_school", async (actor, args) => {
        const personId = text(args, "person_id", 80);
        const institution = text(args, "institution");
        const year = (key: string) => {
          const value = args[key];
          if (value === undefined || value === null) return null;
          if (typeof value !== "number") throw new OperatorError(`${key} is a four-digit year.`);
          return value;
        };
        const fromYear = year("first_year");
        const toYear = year("last_year");
        const current = flag(args, "current");
        if (flag(args, "dry_run")) {
          const person = await da.people.get(actor, personId);
          return {
            wouldAdd: {
              institution,
              fromYear,
              toYear,
              becomesTheirSchool: current,
            },
            to: { id: personId, name: person.person.displayName },
            alreadyHas: person.schools.map((school) => school.institution),
          };
        }
        await da.people.addSchool(actor, personId, {
          institution,
          fromYear,
          toYear,
          current,
        });
        return { added: institution };
      }),
    },
    set_officer_school: {
      description:
        "Sets the school on the officer lines that print a name with no school (name exactly as on Names to Review, institution). Lines that already have a school are not touched. dry_run lists the lines and changes nothing.",
      run: writes("set_officer_school", async (actor, args) => {
        const name = text(args, "name");
        const institution = text(args, "institution");
        const lines = await da.branchOfficers.setMissingSchool(
          actor,
          name,
          institution,
          !flag(args, "dry_run"),
        );
        if (lines.length === 0)
          throw new OperatorError(`No officer line prints ${name} with no school.`);
        return flag(args, "dry_run")
          ? { wouldSet: institution, lines }
          : { set: institution, lines };
      }),
    },
    merge_people: {
      description:
        "Folds one person record into another when they are the same person (both ids from find_people): every printed row, membership, and address of the loser moves to the winner, and the loser stays as a merged record that the person page can split again. dry_run names both and changes nothing.",
      run: writes("merge_people", async (actor, args) => {
        const winnerId = text(args, "winner_id", 80);
        const loserId = text(args, "loser_id", 80);
        if (flag(args, "dry_run")) {
          const [winner, loser] = await Promise.all([
            da.people.get(actor, winnerId),
            da.people.get(actor, loserId),
          ]);
          return {
            wouldKeep: { id: winnerId, name: winner.person.displayName },
            wouldMerge: { id: loserId, name: loser.person.displayName },
          };
        }
        await da.people.merge(actor, winnerId, loserId);
        return { merged: loserId, into: winnerId };
      }),
    },
    refresh_cache: {
      description:
        "Drops the stored public pages so the next visit renders from the live database. Run it after a change made by hand to the database (a data load), which the site cannot see; the tools above and the admin pages do it themselves. dry_run says what it would drop and drops nothing.",
      run: tool(async (_actor, args) =>
        flag(args, "dry_run")
          ? { wouldDrop: "the stored public pages" }
          : { purged: await purge("admin api refresh_cache") },
      ),
    },
    email_presenter_times: {
      description:
        "Emails each presenter on a meeting's published program their day, time, session, and room, one mail per person; anyone mailed in the last 12 hours is skipped, and one run mails at most 40. dry_run counts who would be mailed and sends nothing.",
      run: tool(async (actor, args) => {
        const meeting = await meetingOf(da, actor, text(args, "meeting", 80));
        const note = typeof args.note === "string" ? args.note.trim().slice(0, 2000) : "";
        if (flag(args, "dry_run")) {
          const { scheduled, people, fresh, batch } = await presenterTimes(env, da, actor, meeting);
          return {
            meeting: meeting.name,
            abstractsOnProgram: scheduled,
            presenters: people.size,
            wouldEmail: batch.length,
            emailedInLast12Hours: people.size - fresh.length,
            leftForAnotherRun: fresh.length - batch.length,
          };
        }
        return emailPresenterTimes(env, da, actor, meeting, note || null);
      }),
    },
  };
}

/** The route's answer: the bearer, the limit and the tools, all site-runtime's operator door. */
export function adminApiResponse(
  request: Request,
  env: Env,
  purge: Purge = purgeViaRenderer,
): Promise<Response> {
  return operatorResponse(request, {
    token: env.ADMIN_OPERATOR_TOKEN,
    limiter: rateLimiterOf(env),
    limitKey: "admin-api",
    tools: adminTools(env, purge),
  });
}
