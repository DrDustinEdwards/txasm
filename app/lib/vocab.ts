// Every controlled vocabulary and default: a readonly array, its union type and a label map each. Safe on both
// sides of the server boundary. The enum columns in app/db/schema.ts mirror these arrays.

export const DEFAULT_WORD_LIMIT = 250;
export const DEFAULT_CURRENCY = "usd";

export const SEASONS = ["spring", "fall"] as const;
export type Season = (typeof SEASONS)[number];
export const SEASON_LABELS: Record<Season, string> = {
  spring: "Spring",
  fall: "Fall",
};
/** A meeting's name as its printed program gives it, and as every page names it: "2026 Fall Meeting". */
export const meetingName = (season: Season, year: number) =>
  `${year} ${SEASON_LABELS[season]} Meeting`;

export const EDITION_STATUSES = [
  "draft",
  "registration_open",
  "submission_open",
  "review",
  "decisions",
  "scheduled",
  "complete",
  "archived",
] as const;
export type EditionStatus = (typeof EDITION_STATUSES)[number];
export const EDITION_STATUS_LABELS: Record<EditionStatus, string> = {
  draft: "Draft",
  registration_open: "Registration open",
  submission_open: "Submission open",
  review: "Review",
  decisions: "Decisions",
  scheduled: "Scheduled",
  complete: "Complete",
  archived: "Archived",
};
/** What each stage opens and closes, as registrationWindow, submissionWindow, revisionOpen and abstractsArePublic decide
 * it: the line under the Stage select. */
export const EDITION_STATUS_HELP: Record<EditionStatus, string> = {
  draft: "Only organizers see the meeting.",
  registration_open: "Registration is open. Abstracts are not open yet.",
  submission_open: "Registration and abstract submission are open.",
  review: "Registration stays open. No new abstracts are taken.",
  decisions:
    "Registration stays open. No new abstracts are taken; abstracts sent back for revision can be resubmitted.",
  scheduled: "Registration stays open. Abstracts are public from the Abstracts public date.",
  complete: "Registration is closed. The abstracts are public.",
  archived: "Registration is closed. The abstracts are public.",
};
/** The years a meeting may have: from the branch's founding to well past any meeting planned. */
export const EDITION_YEAR_MIN = 1941;
export const EDITION_YEAR_MAX = 2200;
/** The year typed on a meeting form, or null when it is not a year a meeting may have. */
export function meetingYear(raw: string): number | null {
  const year = Number(raw.trim());
  return raw.trim() &&
    Number.isInteger(year) &&
    year >= EDITION_YEAR_MIN &&
    year <= EDITION_YEAR_MAX
    ? year
    : null;
}
/** The name a new meeting gets: the one typed, or the site's pattern ("2027 Spring Meeting") when left blank. */
export const newMeetingName = (typed: string, season: Season, year: number) =>
  typed.trim() || meetingName(season, year);
/** The longest payment instructions a meeting may carry. */
export const PAYMENT_INSTRUCTIONS_MAX = 1500;

const ABSTRACT_STATUSES = [
  "draft",
  "submitted",
  "under_review",
  "revise",
  "accepted",
  "rejected",
  "withdrawn",
] as const;
export type AbstractStatus = (typeof ABSTRACT_STATUSES)[number];
export const ABSTRACT_STATUS_LABELS: Record<AbstractStatus, string> = {
  draft: "Draft",
  submitted: "Submitted",
  under_review: "Under review",
  revise: "Changes requested",
  accepted: "Accepted",
  rejected: "Declined",
  withdrawn: "Withdrawn",
};

// The Pill tone of each status (Capsomer's status tones); an abstract sent back for revision is asking for the author.
export const ABSTRACT_STATUS_TONE: Record<AbstractStatus, "ok" | "warn" | "crit" | "nodata"> = {
  draft: "warn",
  submitted: "ok",
  under_review: "ok",
  revise: "warn",
  accepted: "ok",
  rejected: "crit",
  withdrawn: "nodata",
};

export const ABSTRACT_LEVELS = [
  "undergraduate",
  "graduate",
  "education",
  "high_school",
  "postdoctoral",
  "staff",
  "fellow",
  "faculty",
] as const;
export type AbstractLevel = (typeof ABSTRACT_LEVELS)[number];
export const ABSTRACT_LEVEL_LABELS: Record<AbstractLevel, string> = {
  undergraduate: "Undergraduate",
  graduate: "Graduate",
  education: "Education",
  high_school: "High school",
  postdoctoral: "Postdoctoral",
  staff: "Staff",
  fellow: "Fellow",
  faculty: "Faculty",
};

// What the submission form offers: high school stays a valid level for the archive, but is no longer taken.
export const SUBMISSION_LEVELS = ABSTRACT_LEVELS.filter((level) => level !== "high_school");
// The levels that may enter the student award competition, each ranked on its own.
export const STUDENT_LEVELS = ["undergraduate", "graduate"] as const;
export type StudentLevel = (typeof STUDENT_LEVELS)[number];
export const isStudentLevel = (level: string | null | undefined): level is StudentLevel =>
  (STUDENT_LEVELS as readonly string[]).includes(level ?? "");

/** A competition group's name: "Undergraduate oral", "Graduate poster". */
export function competitionGroupLabel(level: StudentLevel, format: "oral" | "poster" | null) {
  return `${ABSTRACT_LEVEL_LABELS[level]} ${format ?? "(oral or poster not decided)"}`;
}

export const JUDGING_SECTIONS = ["content", "presentation"] as const;
export type JudgingSection = (typeof JUDGING_SECTIONS)[number];
export const JUDGING_SECTION_LABELS: Record<JudgingSection, string> = {
  content: "Content",
  presentation: "Presentation",
};
export const JUDGING_SCORES = [1, 2, 3, 4, 5] as const;
export const JUDGING_SCORE_LABELS = ["Poor", "Fair", "Good", "Very good", "Excellent"] as const;
export const DEFAULT_JUDGES_PER_ENTRY = 3;

export const ABSTRACT_FORMATS = ["oral", "poster"] as const;
export type AbstractFormat = (typeof ABSTRACT_FORMATS)[number];
export const ABSTRACT_FORMAT_LABELS: Record<AbstractFormat, string> = {
  oral: "Oral",
  poster: "Poster",
};

// A book abstract code is a level letter, a format letter and a running number (UO1, GP3, PP2).
export const LEVEL_CODE_LETTERS: Record<AbstractLevel, string> = {
  undergraduate: "U",
  graduate: "G",
  education: "E",
  postdoctoral: "P",
  high_school: "H",
  staff: "S",
  fellow: "F",
  // Faculty thematic talks use category-based printed codes (e.g. ARM-1F); "L" is
  // the generated-code letter for faculty (F is taken by fellow).
  faculty: "L",
};
export const FORMAT_CODE_LETTERS: Record<AbstractFormat, string> = {
  oral: "O",
  poster: "P",
};

// A code is printed (lifted from the book) or generated; a generated one is never shown as the printed record.
const CODE_SOURCES = ["printed", "generated"] as const;
export type CodeSource = (typeof CODE_SOURCES)[number];
export const PRESENTATION_PREFERENCES = ["oral", "poster", "either"] as const;
export type PresentationPreference = (typeof PRESENTATION_PREFERENCES)[number];
export const PRESENTATION_PREFERENCE_LABELS: Record<PresentationPreference, string> = {
  oral: "Oral",
  poster: "Poster",
  either: "Either",
};

// The decided oral/poster placement on an accepted abstract.
export const PRESENTATION_TYPES = ["oral", "poster"] as const;
export type PresentationType = (typeof PRESENTATION_TYPES)[number];
export const PRESENTATION_TYPE_LABELS: Record<PresentationType, string> = {
  oral: "Oral",
  poster: "Poster",
};

export const REGISTRATION_KINDS = ["attendance", "addon"] as const;
export type RegistrationKind = (typeof REGISTRATION_KINDS)[number];
export const REGISTRATION_KIND_LABELS: Record<RegistrationKind, string> = {
  attendance: "Registration type",
  addon: "Add-on",
};
const PAYMENT_STATUSES = ["unpaid", "paid", "refunded", "waived"] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];
export const PAYMENT_STATUS_LABELS: Record<PaymentStatus, string> = {
  unpaid: "Not paid",
  paid: "Paid",
  refunded: "Refunded",
  waived: "No charge",
};
// Who served at a meeting (app/db/service-schema.ts, meeting_role), in the order the page lists them.
export const MEETING_ROLES = [
  "organizer",
  "local_host",
  "program_chair",
  "reviewer",
  "judge",
  "moderator",
  "speaker",
] as const;
export type MeetingRole = (typeof MEETING_ROLES)[number];
// The roles a public profile lists: reviewers and judges are anonymous to the authors they score, so theirs stay off it.
export const PUBLIC_MEETING_ROLES: readonly MeetingRole[] = MEETING_ROLES.filter(
  (role) => role !== "reviewer" && role !== "judge",
);
export const MEETING_ROLE_LABELS: Record<MeetingRole, string> = {
  organizer: "Organizer",
  local_host: "Local host",
  program_chair: "Program chair",
  reviewer: "Reviewer",
  judge: "Judge",
  moderator: "Moderator",
  speaker: "Speaker",
};
// The groups that can have a public page at /people/<slug> (platform setting profile_roles). An officer is anyone on the
// branch officers page, past or present; faculty are the presenting authors of faculty-level accepted abstracts
// (data-access/people-profiles.ts).
export const PROFILE_ROLES = [
  "officer",
  "award_recipient",
  "award_mentor",
  "organizer",
  "speaker",
  "faculty",
] as const;
export type ProfileRole = (typeof PROFILE_ROLES)[number];
/** The groups with pages until an admin changes the setting. Invited speakers are left out: mostly outside guests who
 * give one talk, already named in the meeting's program (Dustin, 2026-12-08: pages are for branch members). */
export const DEFAULT_PROFILE_ROLES: readonly ProfileRole[] = PROFILE_ROLES.filter(
  (role) => role !== "speaker",
);
export const PROFILE_ROLE_LABELS: Record<ProfileRole, string> = {
  officer: "Branch officers",
  award_recipient: "Award recipients",
  award_mentor: "Award mentors",
  organizer: "Meeting organizers",
  speaker: "Invited speakers",
  faculty: "Faculty",
};
/** How many months back a last-active date still counts as an active member (platform setting active_months). */
export const DEFAULT_ACTIVE_MONTHS = 24;

// Where an email address on a person's record came from (person_email.source).
export const EMAIL_SOURCE_LABELS = {
  record: "From a record",
  account: "Proved by the person",
  imported: "Imported contact",
} as const;
export type MembershipKind = "registration" | "dues";
export const MEMBERSHIP_KIND_LABELS: Record<MembershipKind, string> = {
  registration: "Registered for a meeting",
  dues: "Paid dues",
};
export const PAYMENT_METHODS = ["card", "paypal", "check", "invoice", "other"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];
export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  card: "Card",
  paypal: "PayPal",
  check: "Check",
  invoice: "Invoice",
  other: "Other",
};

export const REVIEW_RECOMMENDATIONS = ["accept", "reject", "revise"] as const;
export const CONFLICT_REASONS = ["author", "coauthor", "colleague", "other"] as const;
export type ConflictReason = (typeof CONFLICT_REASONS)[number];
export const CONFLICT_REASON_LABELS: Record<ConflictReason, string> = {
  author: "I am an author",
  coauthor: "I have co-authored with an author",
  colleague: "An author is a close colleague",
  other: "Other",
};
export const DECISION_OUTCOMES = ["accept", "reject", "revise"] as const;
export type DecisionOutcome = (typeof DECISION_OUTCOMES)[number];
// One set of words for the three choices, whoever is looking: a reviewer recommends, a chair decides and an author reads the
// result. The verbs are what a reviewer or chair picks; the labels are what the author sees.
export const DECISION_OUTCOME_ACTIONS: Record<DecisionOutcome, string> = {
  accept: "Accept",
  revise: "Ask for changes",
  reject: "Decline",
};
/** "2 reviews: 1 accepts, 1 asks for changes": the chair's line under an abstract, a count of one taking the singular verb. */
export function reviewSummary(
  reviewCount: number,
  { accept, revise, reject }: { accept: number; revise: number; reject: number },
): string {
  if (reviewCount === 0) return "No reviews in yet";
  const parts = [
    accept ? `${accept} ${accept === 1 ? "accepts" : "accept"}` : "",
    revise ? `${revise} ${revise === 1 ? "asks" : "ask"} for changes` : "",
    reject ? `${reject} ${reject === 1 ? "declines" : "decline"}` : "",
  ].filter(Boolean);
  return `${reviewCount} review${reviewCount === 1 ? "" : "s"}: ${parts.join(", ")}`;
}

export const DECISION_OUTCOME_LABELS: Record<DecisionOutcome, string> = {
  accept: "Accepted",
  reject: "Declined",
  revise: "Changes requested",
};

export const PROGRAM_ITEM_KINDS = [
  "talk",
  "poster",
  "keynote",
  "award",
  "meal",
  "break",
  "business",
  "social",
  "panel",
  "networking",
  "career",
  "other",
] as const;
export type ProgramItemKind = (typeof PROGRAM_ITEM_KINDS)[number];
const PROGRAM_ITEM_KIND_LABELS: Record<ProgramItemKind, string> = {
  talk: "Talk",
  poster: "Poster",
  keynote: "Keynote",
  award: "Award Lecture",
  meal: "Meal",
  break: "Break",
  business: "Business Meeting",
  social: "Social",
  panel: "Panel",
  networking: "Networking",
  career: "Career",
  other: "Other",
};
export function programKindLabel(kind: ProgramItemKind): string {
  return PROGRAM_ITEM_KIND_LABELS[kind] ?? "Other";
}

export const SPEAKER_ROLES = [
  "keynote",
  "goldschmidt_lecture",
  "award_lecture",
  "career",
  "other",
] as const;
export type SpeakerRole = (typeof SPEAKER_ROLES)[number];
const SPEAKER_ROLE_LABELS: Record<SpeakerRole, string> = {
  keynote: "Keynote",
  goldschmidt_lecture: "Goldschmidt Lecture",
  award_lecture: "Award Lecture",
  career: "Career",
  other: "Other",
};
export function speakerRoleLabel(role: SpeakerRole | null): string {
  return role ? (SPEAKER_ROLE_LABELS[role] ?? "Other") : "";
}

// Documents (app/db/schema.ts, document).

export const DOCUMENT_CATEGORIES = [
  "newsletter",
  "abstract_book",
  "program",
  "brand_image",
  "other",
] as const;
export type DocumentCategory = (typeof DOCUMENT_CATEGORIES)[number];
export const DOCUMENT_CATEGORY_LABELS: Record<DocumentCategory, string> = {
  newsletter: "Newsletter",
  abstract_book: "Abstract book",
  program: "Program",
  // Internal value stays brand_image; only this label may be reworded.
  brand_image: "Brand images",
  other: "Other",
};

// The viewer's branch: PDF.js for a pdf, a plain <img> for an image.
const DOCUMENT_FILE_KINDS = ["pdf", "image"] as const;
export type DocumentFileKind = (typeof DOCUMENT_FILE_KINDS)[number];

// Accepted upload types: PDF for publications, these images for brand_image. Checked on the server.
export const PDF_MIME_TYPE = "application/pdf";
export const IMAGE_MIME_TYPES = [
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
  "image/svg+xml",
] as const;

const IMAGE_DOCUMENT_CATEGORIES = ["brand_image"] as const;

export function isImageCategory(category: DocumentCategory): boolean {
  return (IMAGE_DOCUMENT_CATEGORIES as readonly string[]).includes(category);
}

export function allowedMimeTypesForCategory(category: DocumentCategory): readonly string[] {
  return isImageCategory(category) ? IMAGE_MIME_TYPES : [PDF_MIME_TYPE];
}

export function fileKindForMime(mime: string): DocumentFileKind {
  return mime === PDF_MIME_TYPE ? "pdf" : "image";
}

const MIME_EXTENSIONS: Record<string, string> = {
  [PDF_MIME_TYPE]: "pdf",
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/svg+xml": "svg",
};
export function extensionForMime(mime: string): string {
  return MIME_EXTENSIONS[mime] ?? "bin";
}

const MAX_IMAGE_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB
const MAX_PDF_UPLOAD_BYTES = 50 * 1024 * 1024; // 50 MB
export function maxUploadBytesForKind(kind: DocumentFileKind): number {
  return kind === "image" ? MAX_IMAGE_UPLOAD_BYTES : MAX_PDF_UPLOAD_BYTES;
}

export const DOCUMENT_STATUSES = ["draft", "published"] as const;
export type DocumentStatus = (typeof DOCUMENT_STATUSES)[number];
// Suggested sponsor tiers; the column is free text, so a meeting can name its own.

export const SPONSOR_TIERS = ["Platinum", "Gold", "Silver", "Bronze", "Partner"] as const;

// Sections of the branch officers page, in page order.
export const OFFICER_SECTIONS = ["officer", "board", "past"] as const;
export type OfficerSection = (typeof OFFICER_SECTIONS)[number];

export const OFFICER_SECTION_LABELS: Record<OfficerSection, string> = {
  officer: "Current Officers",
  board: "Advisory Board",
  past: "Past Branch Officers",
};

// The mail the site logs when a chair sends it (data-access/email-log.ts) and the words a chair reads for each.
export const SENT_EMAIL_KINDS = [
  "presenter_reminder",
  "reviewer_reminder",
  "judge_reminder",
  "decision",
  "registration",
  "abstract",
  "role",
] as const;
export type SentEmailKind = (typeof SENT_EMAIL_KINDS)[number];
export const SENT_EMAIL_KIND_LABELS: Record<SentEmailKind, string> = {
  presenter_reminder: "Presenter reminders",
  reviewer_reminder: "Reviewer reminders",
  judge_reminder: "Judge reminders",
  decision: "Decisions",
  registration: "Registration",
  abstract: "Abstracts",
  role: "Roles",
};

/** How the record knows a person was at a meeting (data-access/people-activity.ts meetingsAttended), in the order shown. */
export const MEETING_TIES = [
  "registered",
  "presented",
  "coauthored",
  "served",
  "listed_presenting",
  "listed_coauthor",
  "submitted",
] as const;
export type MeetingTie = (typeof MEETING_TIES)[number];
export const MEETING_TIE_LABELS: Record<MeetingTie, string> = {
  registered: "Registered",
  presented: "Presented",
  coauthored: "Co-author",
  served: "Served",
  listed_presenting: "Presenting author in Oxford Abstracts",
  listed_coauthor: "Co-author in Oxford Abstracts",
  submitted: "Submitted in Oxford Abstracts",
};

/** How long each email-change link works: an hour, Better Auth's default, said in the mail and on the account page. */
export const EMAIL_CHANGE_EXPIRES_IN_SECONDS = 60 * 60;
export const EMAIL_CHANGE_EXPIRES_IN_WORDS = "1 hour";

/** Meetings newest first by year and season, the order every meeting list reads in. An old meeting has no start date, so
 * the date cannot order them. */
export function newestMeetingFirst(
  a: { year: number; season: string },
  b: { year: number; season: string },
): number {
  return b.year - a.year || (b.season === "fall" ? 1 : 0) - (a.season === "fall" ? 1 : 0);
}

/** The meeting roles an admin grants (GRANTABLE_ROLES in data-access/roles.ts), as the Roles page names them. */
export const GRANTABLE_ROLE_LABELS: Record<
  "chair" | "reviewer" | "judge",
  { one: string; many: string }
> = {
  chair: { one: "Chair", many: "Chairs" },
  reviewer: { one: "Reviewer", many: "Reviewers" },
  judge: { one: "Judge (student awards)", many: "Judges" },
};

/** The most add-ons of one kind a registrant may order (registrations.ts refuses more). */
export const MAX_ADDON_QUANTITY = 20;

/** The longest answer each attendee field keeps (registrations.ts cuts to these), as the forms' maxLength. */
export const ATTENDEE_LIMITS = {
  firstName: 80,
  lastName: 80,
  email: 200,
  institution: 200,
  badgeName: 60,
  dietary: 200,
  accessNeeds: 500,
  emergencyContact: 200,
} as const;
