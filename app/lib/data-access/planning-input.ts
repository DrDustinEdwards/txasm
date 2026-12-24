// What each form of a meeting's plan may hold, checked and trimmed before it is stored.
import { isEmail } from "@dustinedwards/site-runtime/email";
import { isHttpUrl } from "@dustinedwards/site-runtime/url";
import { isDay, isPlanArea, PLAN_PAGES } from "../planning";
import { clipText, ValidationError } from "./core";

const NAME_MAX = 200;
const NOTE_MAX = 2000;
const STEPS_MAX = 20;
const COUNT_MAX = 100_000;
/** The most one line or estimate may hold, in cents: $10 million, far past any meeting, so a slip of the keys is refused. */
const AMOUNT_MAX = 1_000_000_000;

export interface TaskInput {
  area: string;
  title: string;
  owner: string | null;
  dueOn: string | null;
  page: string | null;
  note: string | null;
  /** The titles of its steps, in order. */
  steps: string[];
}
export interface LineInput {
  kind: string;
  section: string | null;
  label: string;
  quantity: number | null;
  unitCents: number | null;
  taxed: boolean;
  actualCents: number | null;
  note: string | null;
}
export interface ContactInput {
  role: string;
  name: string;
  organization: string | null;
  email: string | null;
  phone: string | null;
  note: string | null;
}
export interface MealInput {
  name: string;
  servedOn: string | null;
  servedAt: string | null;
  headcount: number | null;
  caterer: string | null;
  note: string | null;
}
export interface RoomInput {
  room: string;
  usedOn: string | null;
  startsAt: string | null;
  endsAt: string | null;
  purpose: string | null;
  note: string | null;
}
export interface LinkInput {
  label: string;
  url: string;
}
export interface PricingInput {
  people: number | null;
  registrationCents: number | null;
  taxBps: number | null;
}
export interface VenueNotes {
  arrival: string | null;
  equipment: string | null;
  contract: string | null;
}

const named = (value: string, what: string) => {
  const text = clipText(value, NAME_MAX);
  if (!text) throw new ValidationError(`Enter ${what}.`);
  return text;
};
const day = (value: string | null) => {
  if (value !== null && !isDay(value)) throw new ValidationError("Enter a valid date.");
  return value;
};
const amount = (cents: number | null) => {
  if (cents !== null && (!Number.isInteger(cents) || cents < 0 || cents > AMOUNT_MAX)) {
    throw new ValidationError("Enter an amount from $0 to $10,000,000.");
  }
  return cents;
};

const time = (value: string | null) => {
  if (value !== null && !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) {
    throw new ValidationError("Enter a valid time.");
  }
  return value;
};
/** A count of people or things, or none. */
const count = (value: number | null, what: string, least = 0) => {
  if (value !== null && (!Number.isInteger(value) || value < least || value > COUNT_MAX)) {
    throw new ValidationError(`Enter ${what} as a whole number from ${least} to 100,000.`);
  }
  return value;
};

export function cleanTask(input: TaskInput) {
  if (!isPlanArea(input.area)) throw new ValidationError("Choose an area.");
  if (input.page !== null && !PLAN_PAGES.some((page) => page.id === input.page)) {
    throw new ValidationError("Choose a page from the list.");
  }
  return {
    area: input.area,
    title: named(input.title, "the task"),
    owner: clipText(input.owner, NAME_MAX),
    dueOn: day(input.dueOn),
    page: input.page,
    note: clipText(input.note, NOTE_MAX),
    steps: input.steps.flatMap((step) => clipText(step, NAME_MAX) ?? []).slice(0, STEPS_MAX),
  };
}

export function cleanLine(input: LineInput) {
  if (input.kind !== "income" && input.kind !== "expense") {
    throw new ValidationError("Choose income or expense.");
  }
  return {
    kind: input.kind,
    section: clipText(input.section, NAME_MAX),
    label: named(input.label, "what the line is for"),
    quantity: count(input.quantity, "the quantity"),
    unitCents: amount(input.unitCents),
    taxed: input.kind === "expense" && input.taxed,
    actualCents: amount(input.actualCents),
    note: clipText(input.note, NOTE_MAX),
  };
}

export function cleanContact(input: ContactInput) {
  const email = clipText(input.email, NAME_MAX)?.toLowerCase() ?? null;
  if (email && !isEmail(email)) throw new ValidationError("Enter a valid email address.");
  return {
    role: named(input.role, "what they help with"),
    name: named(input.name, "a name"),
    organization: clipText(input.organization, NAME_MAX),
    email,
    phone: clipText(input.phone, 40),
    note: clipText(input.note, NOTE_MAX),
  };
}

export function cleanMeal(input: MealInput) {
  return {
    name: named(input.name, "the meal"),
    servedOn: day(input.servedOn),
    servedAt: time(input.servedAt),
    headcount: count(input.headcount, "the headcount"),
    caterer: clipText(input.caterer, NAME_MAX),
    note: clipText(input.note, NOTE_MAX),
  };
}

export function cleanRoom(input: RoomInput) {
  const [startsAt, endsAt] = [time(input.startsAt), time(input.endsAt)];
  if (startsAt && endsAt && endsAt <= startsAt) {
    throw new ValidationError("The room has to end after it starts.");
  }
  return {
    room: named(input.room, "the room"),
    usedOn: day(input.usedOn),
    startsAt,
    endsAt,
    purpose: clipText(input.purpose, NAME_MAX),
    note: clipText(input.note, NOTE_MAX),
  };
}

export function cleanLink(input: LinkInput) {
  const url = input.url.trim();
  if (!isHttpUrl(url) || url.length > NOTE_MAX) {
    throw new ValidationError("Enter a link that starts with https://.");
  }
  return { label: named(input.label, "a name for the link"), url };
}

export function cleanPricing(input: PricingInput) {
  const { taxBps } = input;
  if (taxBps !== null && (!Number.isInteger(taxBps) || taxBps < 0 || taxBps > 10_000)) {
    throw new ValidationError("Enter the tax as a percent from 0 to 100, such as 8.25.");
  }
  return {
    people: count(input.people, "the number of people", 1),
    registrationCents: amount(input.registrationCents),
    taxBps,
  };
}

export const cleanNotes = (input: VenueNotes): VenueNotes => ({
  arrival: clipText(input.arrival, NOTE_MAX),
  equipment: clipText(input.equipment, NOTE_MAX),
  contract: clipText(input.contract, NOTE_MAX),
});
