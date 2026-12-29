import { type AbstractLevel, isStudentLevel } from "../vocab";
import type { FieldError } from "../field-errors";
import { isEmail } from "@dustinedwards/site-runtime/email";
import { FieldErrors, ValidationError } from "./core";

export interface AuthorInput {
  firstName: string;
  lastName: string;
  email?: string;
  isPresenting?: boolean;
  isCorresponding?: boolean;
  affiliationOrdinals?: number[]; // the author's affiliations, by their place in the list as sent, from 1
}

export interface AffiliationInput {
  institution: string;
  department?: string;
  city?: string;
  region?: string;
  country?: string;
}

export interface CompetitionInput {
  mentorName?: string;
  mentorEmail?: string;
  inCompetition?: boolean;
  approvalsConfirmed?: boolean;
}

// The mentor and competition columns a save writes. `level` is the level the abstract will have after the save: an
// entry whose level stops being a student level leaves the competition.
export function competitionFields(
  patch: CompetitionInput,
  level: AbstractLevel | null,
  wasEntered: boolean,
) {
  const set: {
    mentorName?: string | null;
    mentorEmail?: string | null;
    inCompetition?: boolean;
    approvalsConfirmed?: boolean;
  } = {};
  if (patch.approvalsConfirmed !== undefined) set.approvalsConfirmed = patch.approvalsConfirmed;
  if (patch.mentorName !== undefined) set.mentorName = patch.mentorName.trim() || null;
  const errors: FieldError[] = [];
  if (patch.mentorEmail !== undefined) {
    const email = patch.mentorEmail.trim().toLowerCase();
    if (email && !isEmail(email)) {
      errors.push({
        id: "mentorEmail",
        text: "Enter the mentor's email address, or leave it blank.",
      });
    }
    set.mentorEmail = email || null;
  }
  if (patch.inCompetition) {
    if (!isStudentLevel(level)) {
      errors.push({
        id: "inCompetition",
        text: "Only undergraduate and graduate presentations can enter the student award competition.",
      });
    }
    set.inCompetition = true;
  } else if (patch.inCompetition === false || (wasEntered && !isStudentLevel(level))) {
    set.inCompetition = false;
  }
  if (errors.length > 0) throw new FieldErrors(errors);
  return set;
}

// A text field from the form's JSON: a string, or nothing. Anything else (a
// number, an object) is refused before the save writes a row.
function textField(value: unknown, what: string): string {
  if (value === undefined || value === null) return "";
  if (typeof value !== "string") throw new ValidationError(`Could not read ${what}.`);
  return value.trim();
}

// A tick from the form's JSON: true, false or nothing. A word ("false") is refused, not read as a tick.
function tickField(value: unknown, what: string): boolean {
  if (value === undefined || value === null) return false;
  if (typeof value !== "boolean") throw new ValidationError(`Could not read ${what}.`);
  return value;
}

// More than a draft keeps: a submitted abstract is held to its own, lower limit (abstract-people.ts).
const DRAFT_AUTHORS_MAX = 100;

function listOf(value: unknown, what: string): Record<string, unknown>[] {
  if (!Array.isArray(value) || !value.every((v) => v !== null && typeof v === "object")) {
    throw new ValidationError(`Could not read the ${what}.`);
  }
  return value as Record<string, unknown>[];
}

// The named affiliations, each with the place it had in the list as sent: a blank row is dropped.
export function cleanAffiliations(input: unknown) {
  return listOf(input, "affiliations")
    .map((a, i) => {
      const what = `affiliation ${i + 1}`;
      return {
        row: i + 1,
        institution: textField(a.institution, what),
        department: textField(a.department, what) || null,
        city: textField(a.city, what) || null,
        region: textField(a.region, what) || null,
        country: textField(a.country, what) || null,
      };
    })
    .filter((a) => a.institution.length > 0);
}

export function cleanAuthors(input: unknown) {
  const errors: FieldError[] = [];
  const listed = listOf(input, "authors");
  if (listed.length > DRAFT_AUTHORS_MAX) {
    throw new ValidationError(`List up to ${DRAFT_AUTHORS_MAX} authors.`);
  }
  const cleaned = listed
    .map((a, i) => {
      const what = `author ${i + 1}`;
      const ordinals = a.affiliationOrdinals ?? [];
      if (!Array.isArray(ordinals) || !ordinals.every((n) => Number.isInteger(n) && n > 0)) {
        throw new ValidationError(`Could not read ${what}'s affiliations.`);
      }
      const email = textField(a.email, what);
      // A draft may leave the address empty, but one that is typed must be an address.
      if (email && !isEmail(email)) {
        errors.push({
          id: "authors",
          text: `Enter a valid email address for ${what}, or leave it blank.`,
        });
      }
      return {
        firstName: textField(a.firstName, what),
        lastName: textField(a.lastName, what),
        email: email || null,
        isPresenting: tickField(a.isPresenting, what),
        isCorresponding: tickField(a.isCorresponding, what),
        affiliationOrdinals: ordinals as number[],
      };
    })
    .filter((a) => a.firstName.length > 0 || a.lastName.length > 0);
  if (errors.length > 0) throw new FieldErrors(errors);
  return cleaned;
}
