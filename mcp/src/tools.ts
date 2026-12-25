// The TXASM Admin tool list. Each tool is one tool of the site's admin API (/api/admin, app/lib/admin-api.server.ts),
// which acts as the main admin and owns every rule; a tool that changes txasm.org previews first (tool-kit.ts).
import { z } from "zod";
import {
  READ_ONLY,
  type Annotations,
  type ToolDefinition,
} from "@dustinedwards/site-runtime/admin-mcp-kit";
import {
  apiTool,
  confirmSchema,
  confirmationFields,
  confirmedApiTool,
  record,
  type ToolEnv,
} from "./tool-kit";

const meetingSchema = z
  .string()
  .trim()
  .min(1)
  .max(80)
  .describe("The meeting's slug, such as spring-2027 (list_meetings gives them).");

const WRITE: Annotations = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
};

const loose = (shape: z.ZodRawShape = {}) =>
  z.looseObject({ notice: z.string().optional(), ...shape });

export const TOOLS: ToolDefinition<ToolEnv>[] = [
  {
    name: "txasm_whats_next",
    scope: "read",
    config: {
      title: "What waits on the admin",
      description:
        "Start here. Each unfinished meeting's balances owed, refunds owed, abstracts with no reviewer, overdue " +
        "reviews and undecided abstracts; contact messages not handled; how many printed names are not linked to a " +
        "person; and the membership list's lines staged, loaded and waiting. Read only.",
      inputSchema: z.strictObject({}),
      outputSchema: loose({
        meetings: z.array(record),
        messagesWaiting: z.number().nullable(),
        unlinkedNames: z.number(),
        memberList: record,
      }),
      annotations: READ_ONLY,
    },
    handler: (env, _args, signal) => apiTool(env, "whats_next", {}, signal),
  },
  {
    name: "txasm_list_meetings",
    scope: "read",
    config: {
      title: "Meetings",
      description:
        "Every meeting on file, test meetings included: slug, name, stage (status), start and end, venue and city. Read only.",
      inputSchema: z.strictObject({}),
      outputSchema: loose({ items: z.array(record) }),
      annotations: READ_ONLY,
    },
    handler: (env, _args, signal) => apiTool(env, "list_meetings", {}, signal),
  },
  {
    name: "txasm_read_meeting",
    scope: "read",
    config: {
      title: "One meeting",
      description:
        "One meeting by slug: its stage, dates, venue, every deadline and window (submission, review, registration, " +
        "abstracts public), its abstracts counted by status, and its reviews sent of assigned. Read only.",
      inputSchema: z.strictObject({ meeting: meetingSchema }),
      outputSchema: loose({ abstracts: z.array(record), reviews: record }),
      annotations: READ_ONLY,
    },
    handler: (env, args, signal) => apiTool(env, "read_meeting", { meeting: args.meeting }, signal),
  },
  {
    name: "txasm_find_people",
    scope: "read",
    config: {
      title: "Find people",
      description:
        "People on file whose name matches the query, at most 25: id, name and school. Use it to check a name from " +
        "txasm_names_to_review before saying it is someone. Read only.",
      inputSchema: z.strictObject({
        query: z.string().trim().min(2).max(100).describe("Part of a name, such as Garcia."),
      }),
      outputSchema: loose({ items: z.array(record) }),
      annotations: READ_ONLY,
    },
    handler: (env, args, signal) => apiTool(env, "find_people", { query: args.query }, signal),
  },
  {
    name: "txasm_names_to_review",
    scope: "read",
    config: {
      title: "Names to review",
      description:
        "The names the site could not settle on its own, from the officer list, abstract authors and the membership " +
        "list: each with why (different institutions, no institution, near spelling...), the names and the schools. " +
        "The admin's Names to Review page shows the same. Read only.",
      inputSchema: z.strictObject({}),
      outputSchema: loose({
        officers: z.array(record),
        authors: z.array(record),
        members: z.array(record),
      }),
      annotations: READ_ONLY,
    },
    handler: (env, _args, signal) => apiTool(env, "names_to_review", {}, signal),
  },
  {
    name: "txasm_load_member_list",
    scope: "write",
    config: {
      title: "Load the membership list",
      description:
        "Loads the staged membership list lines no run has loaded: each joins the person its address is on file for, " +
        "then the person whose name and school fit, or a new person; a name on file at another school waits on Names " +
        "to Review. Safe to run again. The first call counts what it would do and changes nothing.",
      inputSchema: z.strictObject({ confirm: confirmSchema }),
      outputSchema: loose({ ...confirmationFields }),
      annotations: WRITE,
    },
    handler: (env, args, signal) => confirmedApiTool(env, "load_member_list", args, signal),
  },
  {
    name: "txasm_same_person",
    scope: "write",
    config: {
      title: "Same person",
      description:
        "Says a membership list name waiting on Names to Review is a person already on file (person_id from " +
        "txasm_find_people): its lines join them and its addresses are filed on them. The first call names the person " +
        "and changes nothing.",
      inputSchema: z.strictObject({
        name: z
          .string()
          .trim()
          .min(2)
          .max(200)
          .describe("The name as the membership list prints it."),
        person_id: z
          .string()
          .trim()
          .min(1)
          .max(80)
          .describe("The person's id from txasm_find_people."),
        confirm: confirmSchema,
      }),
      outputSchema: loose({ ...confirmationFields }),
      annotations: WRITE,
    },
    handler: (env, args, signal) => confirmedApiTool(env, "same_person", args, signal),
  },
  {
    name: "txasm_add_school",
    scope: "write",
    config: {
      title: "Add a school to a person",
      description:
        "Adds a school a person is or was at (person_id from txasm_find_people), with optional first and last years; " +
        "no last year means there now. The site reads it beside their own school when it matches names. The first " +
        "call names the person and changes nothing.",
      inputSchema: z.strictObject({
        person_id: z
          .string()
          .trim()
          .min(1)
          .max(80)
          .describe("The person's id from txasm_find_people."),
        institution: z.string().trim().min(2).max(200).describe("The school's name."),
        first_year: z.number().int().min(1900).max(2100).optional(),
        last_year: z.number().int().min(1900).max(2100).optional(),
        current: z
          .boolean()
          .optional()
          .describe(
            "True when this is where they are now: it becomes the school on their record, even if it is already listed as another school, and the one that was there is kept as another.",
          ),
        confirm: confirmSchema,
      }),
      outputSchema: loose({ ...confirmationFields }),
      annotations: WRITE,
    },
    handler: (env, args, signal) => confirmedApiTool(env, "add_school", args, signal),
  },
  {
    name: "txasm_set_officer_school",
    scope: "write",
    config: {
      title: "Set the school on an officer line",
      description:
        "Gives the school to the officer lines that print a name with no school (name exactly as txasm_names_to_review " +
        "shows it). Lines that already have a school are not touched. The first call lists the lines and changes nothing.",
      inputSchema: z.strictObject({
        name: z
          .string()
          .trim()
          .min(2)
          .max(200)
          .describe("The name as printed on the officer line."),
        institution: z.string().trim().min(2).max(200).describe("The school's name."),
        confirm: confirmSchema,
      }),
      outputSchema: loose({ ...confirmationFields }),
      annotations: WRITE,
    },
    handler: (env, args, signal) => confirmedApiTool(env, "set_officer_school", args, signal),
  },
  {
    name: "txasm_merge_people",
    scope: "write",
    config: {
      title: "Merge two people",
      description:
        "Folds a duplicate person record (loser_id) into the one to keep (winner_id), both from txasm_find_people: its " +
        "printed rows, memberships and addresses move to the winner, and the loser stays as a merged record the person " +
        "page can split again. The first call names both and changes nothing.",
      inputSchema: z.strictObject({
        winner_id: z.string().trim().min(1).max(80).describe("The person to keep."),
        loser_id: z.string().trim().min(1).max(80).describe("The duplicate to fold into them."),
        confirm: confirmSchema,
      }),
      outputSchema: loose({ ...confirmationFields }),
      annotations: WRITE,
    },
    handler: (env, args, signal) => confirmedApiTool(env, "merge_people", args, signal),
  },
  {
    name: "txasm_refresh_cache",
    scope: "write",
    config: {
      title: "Refresh what the site has stored",
      description:
        "Drops the stored public pages so the next visit shows the live database. Use it after a change made by hand " +
        "to the database (a data load), which the site cannot see; the other write tools and the admin pages do it " +
        "themselves. The first call changes nothing.",
      inputSchema: z.strictObject({ confirm: confirmSchema }),
      outputSchema: loose({ ...confirmationFields }),
      annotations: WRITE,
    },
    handler: (env, args, signal) => confirmedApiTool(env, "refresh_cache", args, signal),
  },
  {
    name: "txasm_email_presenter_times",
    scope: "write",
    config: {
      title: "Email presenters their times",
      description:
        "Emails each presenter on a meeting's published program their day, time, session and room, one mail per " +
        "person, with an optional note at the top; anyone mailed in the last 12 hours is skipped, and one run " +
        "mails at most 40. The first call counts who would get it and sends nothing. Sent email cannot be recalled.",
      inputSchema: z.strictObject({
        meeting: meetingSchema,
        note: z
          .string()
          .trim()
          .max(2000)
          .optional()
          .describe("Optional. A line at the top of every mail."),
        confirm: confirmSchema,
      }),
      outputSchema: loose({ ...confirmationFields }),
      annotations: { ...WRITE, idempotentHint: false, openWorldHint: true },
    },
    handler: (env, args, signal) => confirmedApiTool(env, "email_presenter_times", args, signal),
  },
];
