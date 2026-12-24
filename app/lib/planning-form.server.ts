// What the three pages of a meeting's plan share on the server: who is posting, and how each form reads.
import { env } from "cloudflare:workers";
import { readForm } from "@dustinedwards/site-runtime/body";
import { requireFields } from "./admin-form.server";
import { requireMeetingRead } from "./auth.server";
import { FieldErrors, getDataAccess, ValidationError, type Actor } from "./data-access";
import type {
  ContactInput,
  LineInput,
  MealInput,
  TaskInput,
  VenueNotes,
} from "./data-access/planning";
import { FORM_LIMIT, optionalId } from "./form.server";
import { money } from "./registration-form.server";

/** The posted form, who sent it, the row it is about (null for a new one), and the address to go back to. */
export async function planForm(request: Request, editionId: string) {
  const { actor } = await requireMeetingRead(request, editionId);
  const { planning } = getDataAccess(env);
  const form = await readForm(request, FORM_LIMIT);
  const id = optionalId(form.get("id"));
  // In the browser a form posts to the page's own address with .data on its end.
  const url = new URL(request.url);
  return {
    actor,
    planning,
    form,
    id,
    /** The end of the ids of this form's fields, as the page gives them. */
    suffix: `-${id ?? "new"}`,
    intent: String(form.get("intent") ?? ""),
    back: `${url.pathname.replace(/\.data$/, "")}${url.search}`,
  };
}

const text = (form: FormData, name: string) => String(form.get(name) ?? "");

export function readTask(form: FormData, suffix: string): TaskInput {
  requireFields(form, { title: "the task" }, suffix);
  return {
    area: text(form, "area"),
    title: text(form, "title"),
    owner: optionalId(form.get("owner")),
    dueOn: optionalId(form.get("dueOn")),
    page: optionalId(form.get("page")),
    note: optionalId(form.get("note")),
  };
}

/** An optional dollar amount; one that cannot be read is an error on its own field. */
function amount(form: FormData, name: string, suffix: string): number | null {
  try {
    return money(form, name, "an amount", false);
  } catch (error) {
    if (!(error instanceof ValidationError)) throw error;
    throw new FieldErrors([{ id: `${name}${suffix}`, text: error.message }]);
  }
}

export function readLine(form: FormData, suffix: string): LineInput {
  requireFields(form, { label: "what the line is for" }, suffix);
  return {
    kind: text(form, "kind"),
    label: text(form, "label"),
    expectedCents: amount(form, "expected", suffix),
    actualCents: amount(form, "actual", suffix),
    note: optionalId(form.get("note")),
  };
}

export const readEstimate = (form: FormData) => amount(form, "expected", "-registration");

export function readContact(form: FormData, suffix: string): ContactInput {
  requireFields(form, { role: "what they help with", name: "a name" }, suffix);
  return {
    role: text(form, "role"),
    name: text(form, "name"),
    organization: optionalId(form.get("organization")),
    email: optionalId(form.get("email")),
    phone: optionalId(form.get("phone")),
    note: optionalId(form.get("note")),
  };
}

export function readMeal(form: FormData, suffix: string): MealInput {
  requireFields(form, { name: "the meal" }, suffix);
  const headcount = optionalId(form.get("headcount"));
  return {
    name: text(form, "name"),
    servedOn: optionalId(form.get("servedOn")),
    servedAt: optionalId(form.get("servedAt")),
    headcount: headcount === null ? null : Number(headcount),
    caterer: optionalId(form.get("caterer")),
    note: optionalId(form.get("note")),
  };
}

export const readVenueNotes = (form: FormData): VenueNotes => ({
  rooms: optionalId(form.get("rooms")),
  arrival: optionalId(form.get("arrival")),
  equipment: optionalId(form.get("equipment")),
  contract: optionalId(form.get("contract")),
});

/** What the plan reads of a meeting for its head: its dates, and the place its public pages show. */
export async function planMeeting(actor: Actor, editionId: string) {
  const row = await getDataAccess(env).editions.getById(actor, editionId);
  const { id, name, meetingStartsAt, meetingEndsAt, venueName, venueAddress, city } = row;
  return { id, name, meetingStartsAt, meetingEndsAt, venueName, venueAddress, city };
}
