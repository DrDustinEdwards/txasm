import { deadlinePassed } from "./format";
import { EDITION_STATUSES, type AbstractStatus, type EditionStatus } from "./vocab";

// What to tell a person about a meeting's submission and registration windows, chosen from the meeting's stage and
// its dates together (the window functions in data-access say whether it is open; these say why it is not).

type SubmissionTimes = {
  status: EditionStatus;
  submissionOpensAt: Date | null;
  submissionDeadline: Date | null;
};
type RegistrationTimes = {
  status: EditionStatus;
  registrationOpensAt: Date | null;
  registrationClosesAt: Date | null;
};

const stageOf = (status: EditionStatus) => EDITION_STATUSES.indexOf(status);
const SUBMISSION_STAGE = EDITION_STATUSES.indexOf("submission_open");
const REGISTRATION_STAGE = EDITION_STATUSES.indexOf("registration_open");
const COMPLETE_STAGE = EDITION_STATUSES.indexOf("complete");

type When = (date: Date) => string;

/** Why new abstracts are not being taken yet ("notYet") or any more ("closed"). */
export function submissionClosedLine(
  ed: SubmissionTimes,
  window: "notYet" | "closed",
  when: When,
  now = Date.now(),
): string {
  if (window === "notYet") {
    // Before the stage opens, the date alone would promise too much: the organizers open it when they are ready.
    const planned = ed.submissionOpensAt && ed.submissionOpensAt.getTime() > now;
    if (stageOf(ed.status) < SUBMISSION_STAGE) {
      return planned && ed.submissionOpensAt
        ? `Submission is not open yet. It is planned to open ${when(ed.submissionOpensAt)}.`
        : "Submission is not open yet.";
    }
    return ed.submissionOpensAt
      ? `Submission opens ${when(ed.submissionOpensAt)}.`
      : "Submission is not open yet.";
  }
  if (stageOf(ed.status) > SUBMISSION_STAGE) {
    return "Submissions are closed for this meeting. New abstracts are not being taken.";
  }
  return ed.submissionDeadline
    ? `The submission deadline was ${when(ed.submissionDeadline)}. New abstracts are not being taken.`
    : "Submissions are closed. New abstracts are not being taken.";
}

/**
 * Why an author cannot edit an abstract that is read-only, said in the true terms. It follows authorMayEdit
 * (data-access/abstract-rules): a draft or submitted abstract is locked by the submission window, one sent back for
 * revision by the revision window (closed once the program is set), and every other status is locked by what it is.
 */
export function abstractLockedLine(input: {
  abstractStatus: AbstractStatus;
  edition: SubmissionTimes;
  when: When;
  now?: number;
}): string {
  const { abstractStatus, edition, when, now = Date.now() } = input;
  switch (abstractStatus) {
    case "withdrawn":
      return "This abstract was withdrawn, so it can no longer be edited.";
    case "revise":
      return "The organizers asked for changes, but revisions are closed for this meeting, so this abstract can no longer be edited.";
    case "accepted":
    case "rejected":
      return "This abstract is decided, so it can no longer be edited.";
    case "under_review":
      return "This abstract is under review, so it can no longer be edited.";
    case "draft":
    case "submitted":
      break;
  }
  if (stageOf(edition.status) > SUBMISSION_STAGE) {
    return "Submissions are closed for this meeting, so this abstract can no longer be edited.";
  }
  if (stageOf(edition.status) < SUBMISSION_STAGE) {
    return "Submission is not open for this meeting yet, so this abstract cannot be edited.";
  }
  if (edition.submissionDeadline && deadlinePassed(edition.submissionDeadline, now)) {
    return `The submission deadline was ${when(edition.submissionDeadline)}, so this abstract can no longer be edited.`;
  }
  if (edition.submissionOpensAt && now < edition.submissionOpensAt.getTime()) {
    return "Submission is not open for this meeting yet, so this abstract cannot be edited.";
  }
  return "This abstract can no longer be edited.";
}

/** The line under the register page's title about when registration closes or closed. */
export function registrationDateLine(
  ed: RegistrationTimes,
  when: When,
  now = Date.now(),
): string | null {
  if (!ed.registrationClosesAt) return null;
  return deadlinePassed(ed.registrationClosesAt, now)
    ? `Registration closed ${when(ed.registrationClosesAt)}`
    : `Registration closes ${when(ed.registrationClosesAt)}`;
}

/** The banner for a registration window that is not open. */
export function registrationClosedLine(
  ed: RegistrationTimes,
  window: "notYet" | "closed",
  when: When,
  now = Date.now(),
): string {
  if (window === "notYet") {
    if (stageOf(ed.status) < REGISTRATION_STAGE) return "Registration is not open yet.";
    return ed.registrationOpensAt
      ? `Registration opens ${when(ed.registrationOpensAt)}.`
      : "Registration is not open yet.";
  }
  if (stageOf(ed.status) >= COMPLETE_STAGE) return "Registration is closed. The meeting is over.";
  return ed.registrationClosesAt && deadlinePassed(ed.registrationClosesAt, now)
    ? `Registration closed ${when(ed.registrationClosesAt)}.`
    : "Registration is closed.";
}
