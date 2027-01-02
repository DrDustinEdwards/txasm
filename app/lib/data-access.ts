// The data-access layer is the security boundary. Only
// this file and the modules under ./data-access/ may import ./schema and the
// Drizzle client; an Oxlint no-restricted-imports rule enforces it for every other
// module, so nothing queries Drizzle directly outside this layer. Each module
// under ./data-access/ builds one area from the shared db handle; this file
// assembles them and is the only entry point the rest of the app imports.
import { adminEmails } from "@dustinedwards/site-runtime/access";
import { getDb } from "../db/index.server";
import { type Actor, type DB, loadActor, viewAsActor } from "./data-access/core";
import type { ViewAs } from "./view-as";
import { createAbstracts } from "./data-access/abstracts";
import { createReviews } from "./data-access/reviews";
import { createInstitutions } from "./data-access/institutions";
import { createRoles } from "./data-access/roles";
import { createJudging } from "./data-access/judging";
import { createJudgeScores } from "./data-access/judging-scores";
import { createChairTools } from "./data-access/chair-tools";
import { createReviewAssign } from "./data-access/review-assign";
import { createContactMessages } from "./data-access/contact";
import { createMailForwards } from "./data-access/mail-forwards";
import { createUndeliverable } from "./data-access/undeliverable";
import { createOfficerAccess } from "./data-access/officer-access";
import { createDecisions } from "./data-access/decisions";
import { createBooks } from "./data-access/books";
import { createProgram, createProgramSessions } from "./data-access/program";
import { createProgramItems } from "./data-access/program-items";
import { createPublicAbstracts } from "./data-access/public-abstracts";
import { createAbstractCategories } from "./data-access/abstract-categories";
import { createEditions } from "./data-access/editions";
import { createRegistrationCategories } from "./data-access/registration-fees";
import { createRegistrations } from "./data-access/registrations";
import { createPaymentEvents } from "./data-access/payment-events";
import { createRegistrationAdjust } from "./data-access/registration-adjust";
import { createPaymentList } from "./data-access/payment-list";
import { createPayments } from "./data-access/payments";
import { createPlanning } from "./data-access/planning";
import { createInvitedSpeakers, createSponsors } from "./data-access/speakers-sponsors";
import { createAwardRecipients } from "./data-access/award-recipients";
import { createAwards } from "./data-access/awards";
import { createBranchOfficers } from "./data-access/officers";
import { createPeople } from "./data-access/people";
import { createMeetingRoles } from "./data-access/service";
import { createMemberships } from "./data-access/membership";
import { createMemberList } from "./data-access/member-list";
import { createTrail } from "./data-access/trail";
import { createDocuments } from "./data-access/documents";
import { createSettings } from "./data-access/settings";
import { createMeetingImporter } from "./data-access/importer";
import { createCarrelPages, createPages } from "./data-access/pages";
import { createSitemap } from "./data-access/sitemap";
import { createCarrelMedia } from "./data-access/media";
import { createAccount } from "./data-access/account";
import { createNotices } from "./data-access/notices";
import { createRetention } from "./data-access/retention";
import { createCheckIn } from "./data-access/check-in";
import { createEmailLog } from "./data-access/email-log";
import { createBadges } from "./data-access/badges";
import { createCertificates } from "./data-access/certificates";
import { createRegistrationOwn } from "./data-access/registration-own";
import { createRegistrationChanges } from "./data-access/registration-change";
import { createPresenters } from "./data-access/presenters";
import { createAttention } from "./data-access/attention";
import { createReminders } from "./data-access/reminders";
import { createAwardRecords } from "./data-access/award-records";
import { createReviewFacts } from "./data-access/review-facts";
import { createEditionOptions } from "./data-access/edition-options";
import { createTrailNational } from "./data-access/trail-national";
import { createInstitutionAliases } from "./data-access/people-institutions";
import { createTestMeetings } from "./data-access/test-meetings";

export {
  ForbiddenError,
  DeadlinePassedError,
  ConflictOfInterestError,
  NotFoundError,
  orNotFound,
  ValidationError,
  FieldErrors,
  AlreadyExistsError,
  isAdmin,
  isChair,
  isChairAnywhere,
  isReviewerAnywhere,
  isJudgeAnywhere,
  can,
  givesRoles,
  isOfficer,
  runsRegistrations,
  readsMeeting,
} from "./data-access/core";
export type { Actor, OfficerArea } from "./data-access/core";
export { authorMayEdit, isBlankDraft, submissionWindow } from "./data-access/abstract-rules";
export { finishesDraft } from "./data-access/own-abstract";
export { refundsEndAt, registrationWindow } from "./data-access/registrations";
export type { Payment, SettleOutcome } from "./data-access/payments";
export { MIXED_CART } from "./data-access/payment-channel";
export { STILL_CONFIRMING } from "./data-access/payments";
export { PaymentBusyError, providerOf } from "./data-access/payment-flags";
export type { AuthorInput, AffiliationInput } from "./data-access/abstract-input";
export { GRANTABLE_ROLES } from "./data-access/roles";
export type {
  BookAuthor,
  BookAffiliation,
  BookSectionView,
  BookView,
  BookArrangementInput,
  BookRenderEntry,
  BookRenderData,
} from "./data-access/book-model";
export type {
  ProgramSessionResolved,
  PublicProgramSession,
  ProgramAbstractOption,
  ProgramDay,
  ProgramBookData,
} from "./data-access/program-model";
export type { PublicAbstractSummary } from "./data-access/public-abstracts";
export type { EditionPatch } from "./data-access/editions";
export type { SponsorPublic, SpeakerPublic } from "./data-access/speakers-sponsors";
export type { Officer, PastOfficer, PastOfficerTab } from "./data-access/officers";
export type { PlatformSettings, PlatformSettingsPatch } from "./data-access/settings";
export type { Page, PageSearch, PageWrite, PublishedPage } from "./data-access/pages";
export type { MediaRow } from "./data-access/media";

export type { AbstractFormat, AbstractLevel, ProgramItemKind, Season, SpeakerRole } from "./vocab";

function createDataAccess(db: DB) {
  return {
    abstracts: createAbstracts(db),
    reviews: createReviews(db),
    roles: createRoles(db),
    judging: createJudging(db),
    judgeScores: createJudgeScores(db),
    decisions: createDecisions(db),
    chairTools: createChairTools(db),
    reviewAssign: createReviewAssign(db),
    contactMessages: createContactMessages(db),
    mailForwards: createMailForwards(db),
    undeliverable: createUndeliverable(db),
    officerAccess: createOfficerAccess(db),
    books: createBooks(db),
    programSessions: createProgramSessions(db),
    programItems: createProgramItems(db),
    program: createProgram(db),
    documents: createDocuments(db),
    invitedSpeakers: createInvitedSpeakers(db),
    sponsors: createSponsors(db),
    awards: createAwards(db),
    awardRecipients: createAwardRecipients(db),
    branchOfficers: createBranchOfficers(db),
    people: createPeople(db),
    meetingRoles: createMeetingRoles(db),
    memberships: createMemberships(db),
    memberList: createMemberList(db),
    trail: createTrail(db),
    publicAbstracts: createPublicAbstracts(db),
    institutions: createInstitutions(db),
    editions: createEditions(db),
    registrationCategories: createRegistrationCategories(db),
    registrations: createRegistrations(db),
    payments: createPayments(db),
    paymentList: createPaymentList(db),
    planning: createPlanning(db),
    abstractCategories: createAbstractCategories(db),
    settings: createSettings(db),
    pages: createPages(db),
    sitemap: createSitemap(db),
    account: createAccount(db),
    emailLog: createEmailLog(db),
    checkIn: createCheckIn(db),
    badges: createBadges(db),
    certificates: createCertificates(db),
    registrationOwn: createRegistrationOwn(db),
    registrationChanges: createRegistrationChanges(db),
    registrationAdjust: createRegistrationAdjust(db),
    presenters: createPresenters(db),
    reminders: createReminders(db),
    attention: createAttention(db),
    awardRecords: createAwardRecords(db),
    reviewFacts: createReviewFacts(db),
    editionOptions: createEditionOptions(db),
    trailNational: createTrailNational(db),
    institutionAliases: createInstitutionAliases(db),
    testMeetings: createTestMeetings(db),
  };
}

export type DataAccess = ReturnType<typeof createDataAccess>;

// Entry point for loaders and actions: the data-access layer over the Worker's D1 binding.
export function getDataAccess(env: Env) {
  return createDataAccess(getDb(env));
}

// Platform admin is ADMIN_EMAIL or a CO_OWNER_EMAILS address, read on every
// request as the other sites do; chair and reviewer are grants in D1.
export const isAdminAddress = (env: Env, email: string) =>
  adminEmails(env).includes(email.trim().toLowerCase());

// `viewAs` is set only on an admin's own session (getSessionUser, auth.server.ts); on anyone else it is read past.
export function getActor(
  env: Env,
  user: { id: string; email: string; viewAs?: ViewAs | null },
): Promise<Actor> {
  const admin = isAdminAddress(env, user.email);
  if (admin && user.viewAs) return Promise.resolve(viewAsActor(user.id, user.viewAs));
  return loadActor(getDb(env), user.id, { admin });
}

// The admin API's caller (app/lib/admin-api.server.ts): the account of ADMIN_EMAIL, the site's main admin, with its grants
// read now, or null when that address has never signed in. A machine caller acting as that admin, so every data-layer
// check runs as it does on the admin pages.
export async function getMainAdminActor(env: Env): Promise<Actor | null> {
  const email = (env.ADMIN_EMAIL ?? "").trim().toLowerCase();
  if (!email) return null;
  const db = getDb(env);
  const user = await db.query.user.findFirst({ where: (u, { eq }) => eq(u.email, email) });
  return user ? getActor(env, user) : null;
}

// The payment provider's webhook, a machine caller like the two below: no acting user, let in by the provider's
// signature on each delivery. Only app/lib/payments calls it.
export function getPaymentEvents(env: Env) {
  return createPaymentEvents(getDb(env));
}

// The site's own notices (app/lib/notify.server.ts): a machine caller, reading only what a notice says.
export function getNotices(env: Env) {
  return createNotices(getDb(env));
}

// The daily prune of personal details past their retention period (app/lib/cron.server.ts): a machine caller.
export function getRetention(env: Env) {
  return createRetention(getDb(env));
}

export function getMeetingImporter(env: Env) {
  return createMeetingImporter(getDb(env));
}

// Carrel's write path, parallel to getMeetingImporter: a machine caller with no
// acting user, authenticated by the site API's key, and audited by the
// page_revision row each write appends. Only app/lib/carrel calls it.
export function getCarrelPages(env: Env) {
  return createCarrelPages(getDb(env));
}

// The media library's index, on Carrel's path like the pages: the same machine caller, reached
// only from app/lib/carrel. Its files are in UPLOADS under media/.
export function getCarrelMedia(env: Env) {
  return createCarrelMedia(getDb(env));
}
