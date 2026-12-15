// The abstract edit form as typed: the fields the access layer takes, with the lists and the choices read safely. A level or
// presentation preference that is not one of the known words becomes no level and "either", and a contributors list that is not
// a list is a plain message, never a thrown parse error.
import type { AffiliationInput, AuthorInput } from "./data-access";
import {
  ABSTRACT_LEVELS,
  type AbstractLevel,
  PRESENTATION_PREFERENCES,
  type PresentationPreference,
} from "./vocab";

export function parseAbstractForm(form: FormData) {
  let authors: unknown;
  let affiliations: unknown;
  try {
    authors = JSON.parse(String(form.get("authors") ?? "[]"));
    affiliations = JSON.parse(String(form.get("affiliations") ?? "[]"));
  } catch {
    return { error: "Could not read the authors or affiliations. Try again." };
  }
  if (!Array.isArray(authors) || !Array.isArray(affiliations)) {
    return { error: "Could not read the authors or affiliations. Try again." };
  }

  const prefRaw = String(form.get("presentationPreference") ?? "either");
  const presentationPreference: PresentationPreference = (
    PRESENTATION_PREFERENCES as readonly string[]
  ).includes(prefRaw)
    ? (prefRaw as PresentationPreference)
    : "either";

  const levelRaw = String(form.get("level") ?? "");
  const level = (ABSTRACT_LEVELS as readonly string[]).includes(levelRaw)
    ? (levelRaw as AbstractLevel)
    : null;

  return {
    patch: {
      title: String(form.get("title") ?? ""),
      bodyText: String(form.get("bodyText") ?? ""),
      level,
      categoryId: String(form.get("categoryId") ?? ""),
      presentationPreference,
      mentorName: String(form.get("mentorName") ?? ""),
      mentorEmail: String(form.get("mentorEmail") ?? ""),
      inCompetition: form.get("inCompetition") === "on",
      approvalsConfirmed: form.get("approvalsConfirmed") === "on",
    },
    affiliations: affiliations as AffiliationInput[],
    authors: authors as AuthorInput[],
  };
}
