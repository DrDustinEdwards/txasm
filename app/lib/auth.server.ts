import { rateLimiterOf } from "./bindings.server";
import { SIGN_IN_PATH } from "@dustinedwards/site-runtime/sign-in-path";
import { betterAuth } from "better-auth/minimal";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError } from "better-auth/api";
import { redirect } from "react-router";
import { readForm } from "@dustinedwards/site-runtime/body";
import { fromBase64urlText } from "@dustinedwards/site-runtime/encoding";
import { env, waitUntil } from "cloudflare:workers";
import { OWASP_EVENTS, logEvent, requestFields } from "@dustinedwards/site-runtime/log";
import { emailConfirmURL, sessionLookup, signInOptions } from "@dustinedwards/site-runtime/sign-in";
import * as schema from "../db/schema";
import { getDb } from "../db/index.server";
import {
  ForbiddenError,
  NotFoundError,
  can,
  getActor,
  getDataAccess,
  givesRoles,
  isAdmin,
  isAdminAddress,
  isChair,
  isChairAnywhere,
  isJudgeAnywhere,
  isOfficer,
  isReviewerAnywhere,
  orNotFound,
  readsMeeting,
  runsRegistrations,
  type Actor,
  type OfficerArea,
} from "./data-access";
import { emailChangeEmail, magicLinkEmail, securityNoticeEmail, sendEmail } from "./email.server";
import { siteNames } from "./site-names.server";
import { EMAIL_CONFIRM_PATH } from "./site-meta";
import { accessSignIn, adminAccessOk } from "./access.server";
import type { ViewAs } from "./view-as";
import { hasViewAsCookie, readViewAs } from "./view-as.server";
import { FORM_LIMIT } from "./form.server";
import { memberNext } from "./sign-in-next";
import { EMAIL_CHANGE_EXPIRES_IN_SECONDS, EMAIL_CHANGE_EXPIRES_IN_WORDS } from "./vocab";

// Better Auth on D1/Drizzle, with the family's one sign-in (site-runtime ./sign-in): a passkey first, an emailed link
// before one exists, Turnstile on the link (fails closed without its keys), no passwords, no Google or Apple. Sessions
// and the sign-in rate limit are in D1.
//
// The instance is built once per environment (the worker env is stable within an isolate). The adapter needs the schema
// and Drizzle client, which is why this file sits inside the data/auth boundary.
async function buildAuth(env: Env) {
  const db = getDb(env);
  const names = await siteNames(env);
  const signIn = await signInOptions(env, {
    // Read when the instance is built (once per isolate): the passkey's and sign-in's name for the site.
    siteName: names.shortName || names.orgName,
    // The link and its code in one mail. Dormant until cutover (email.server.ts).
    sendMagicLink: async ({ email, url, token, code }) => {
      const names = await siteNames(env);
      await sendEmail(
        env,
        { to: email, ...magicLinkEmail(email, url, code, names) },
        { secrets: [url, token, code], names },
      );
    },
    // Five sign-in mails an hour and ten typed codes a day per address.
    emailLimiter: rateLimiterOf(env),
    // Each auth event is also a row in auth_events (migration 0030): the person's history on /account,
    // /health's spike check, pruned daily (workers/app.ts).
    eventsDb: env.DB,
    // Each session's last use and coarse place, written when it is read (at most every five minutes), and a device
    // id cookie for the new-device notice (migrations 0029 and 0031; site-runtime ./sign-in, sessionDetails).
    sessionDetails: true,
    // A mail to the account's address for each change to how it signs in: a passkey added or removed,
    // other devices signed out (site-runtime ./sign-in, sendSecurityNotice). Dormant with the rest of the mail.
    sendSecurityNotice: async (_kind, { user, detail }) => {
      const names = await siteNames(env);
      await sendEmail(
        env,
        {
          to: user.email,
          ...securityNoticeEmail(
            user.email,
            detail,
            new URL("/account", env.BETTER_AUTH_URL).href,
            names,
          ),
        },
        { names },
      );
    },
  });

  // A sign-in or an email change stands even when the person's record could not follow it.
  const filed = (work: Promise<void>) =>
    work.catch((error: unknown) =>
      logEvent("person_address_prove_failed", { error }, { level: "error" }),
    );

  // Better Auth's /verify-email link acts on a GET, so a mail scanner would confirm for the
  // person. Both mails carry the site's own page instead (EMAIL_CONFIRM_PATH), whose button posts.
  const emailConfirmUrl = (url: string) => emailConfirmURL(url, EMAIL_CONFIRM_PATH);

  return betterAuth({
    ...signIn,
    // Signing in proves the address: a contact address imported for the person becomes theirs (people-addresses.ts).
    plugins: [
      ...signIn.plugins,
      {
        id: "prove-person-address",
        init: () => ({
          options: {
            databaseHooks: {
              session: {
                create: {
                  after: (session: { userId: string }) =>
                    filed(getDataAccess(env).people.proveSignInAddress(session.userId)),
                },
              },
            },
          },
        }),
      },
    ],
    baseURL: env.BETTER_AUTH_URL,
    secret: env.BETTER_AUTH_SECRET,
    // Only the email change mails a verification link; nothing mails one on request. The name is changed on /account,
    // which holds it to its length (account-actions.server.ts).
    disabledPaths: [...signIn.disabledPaths, "/send-verification-email", "/update-user"],
    user: {
      // An email change is confirmed from the current address first, then from the new one;
      // the change is made on the second, and site-runtime's notice goes to both addresses.
      changeEmail: {
        enabled: true,
        sendChangeEmailConfirmation: async ({ user, newEmail, url, token }) => {
          const link = emailConfirmUrl(url);
          const names = await siteNames(env);
          await sendEmail(
            env,
            {
              to: user.email,
              ...emailChangeEmail(
                user.email,
                link,
                "current",
                newEmail,
                EMAIL_CHANGE_EXPIRES_IN_WORDS,
                names,
              ),
            },
            { secrets: [link, token], names },
          );
        },
      },
      // Self-service deletion from /account. Better Auth asks for a sign-in in the last
      // FRESH_SECONDS and removes the sessions, linked accounts and (by cascade) passkeys.
      // What the person put into a Meeting stays: handOverRecords gives those rows to a
      // "Deleted account" user first (data-access/account.ts). An active admin, chair or
      // reviewer grant is handed over before deleting.
      deleteUser: {
        enabled: true,
        beforeDelete: async (user) => {
          const account = getDataAccess(env).account;
          if ((await account.deletionBlockers(user.id)).length > 0) {
            throw new APIError("BAD_REQUEST", {
              code: "ACCOUNT_HAS_ROLE",
              message: "The account holds a role in a Meeting.",
            });
          }
          await account.handOverRecords(user.id);
        },
      },
    },
    emailVerification: {
      expiresIn: EMAIL_CHANGE_EXPIRES_IN_SECONDS,
      // The change is made: the person's record follows. The link's token, which Better Auth has just verified, names
      // the address the account had.
      afterEmailVerification: async (user, request) => {
        const claims = request && new URL(request.url).searchParams.get("token")?.split(".")[1];
        if (!claims) return;
        const { email } = JSON.parse(fromBase64urlText(claims)) as { email: string };
        await filed(getDataAccess(env).people.moveSignInAddress(email, user.email));
      },
      // The second step of an email change: the link to the new address (user.email is it here).
      sendVerificationEmail: async ({ user, url, token }) => {
        const link = emailConfirmUrl(url);
        const names = await siteNames(env);
        await sendEmail(
          env,
          {
            to: user.email,
            ...emailChangeEmail(
              user.email,
              link,
              "new",
              undefined,
              EMAIL_CHANGE_EXPIRES_IN_WORDS,
              names,
            ),
          },
          { secrets: [link, token], names },
        );
      },
    },
    // A notice is mailed after the answer, not before it. The instance is kept per isolate, so it
    // has no request's ctx; cloudflare:workers' waitUntil is the same call for the current request.
    advanced: { ...signIn.advanced, backgroundTasks: { handler: (promise) => waitUntil(promise) } },
    database: drizzleAdapter(db, {
      provider: "sqlite",
      schema: {
        user: schema.user,
        account: schema.account,
        verification: schema.verification,
        session: schema.session,
        rateLimit: schema.rateLimit,
        passkey: schema.passkey,
      },
    }),
  });
}

type AuthInstance = Awaited<ReturnType<typeof buildAuth>>;

// Only a finished setup is kept, never one still being built: Workers does not let a promise settle in a request other
// than the one that made it, so a second request waiting on a first request's build fails when that first request
// ends before the build does ("This promise was created by a request that has since ended"). Two requests that meet
// a cold isolate each build their own; the later one to finish replaces the earlier in the cache.
const cache = new WeakMap<Env, AuthInstance>();

export async function getAuth(env: Env): Promise<AuthInstance> {
  const existing = cache.get(env);
  if (existing) return existing;
  const auth = await buildAuth(env);
  cache.set(env, auth);
  return auth;
}

export interface SessionUser {
  id: string;
  email: string;
  name: string | null;
  /** An admin seeing the site as a role (View As); absent on everyone else's session. */
  viewAs?: ViewAs;
}

export interface AdminContext {
  user: SessionUser;
  actor: Actor;
}

export interface UserContext {
  user: SessionUser | null;
  /** What the user may do on this request (withAccess), for a loader that reads more. Never returned to the browser. */
  actor: Actor | null;
  /** On the admin roster, before Access or after: which links to show, never what to read. */
  isAdmin: boolean;
  isReviewer: boolean;
  isJudge: boolean;
  isChair: boolean;
  /** The parts of the admin area a current officer may open; empty for everyone else, an admin included. */
  areas: OfficerArea[];
  /** The meetings they chair by a grant (an admin chairs every meeting and is told apart by isAdmin). */
  chairOf: string[];
}

export interface ChairContext {
  user: SessionUser;
  actor: Actor;
}

// The session, or null when signed out, and also when auth is not configured yet (no secret) so public pages
// still render before cutover. A fault reading the session is thrown, not read as signed out: an outage must look
// like one (an error page and a report), never like a sign-out that sends a signed-in person to the login page.
export async function readSession(request: Request) {
  if (!env.BETTER_AUTH_SECRET) return null;
  // site-runtime sessionLookup: the request on a GET, so the session's last use and place move with it
  // (sessionDetails above), and always asResponse: false, without which Better Auth answers with a
  // Response that has no user.
  const auth = await getAuth(env);
  const session = await auth.api.getSession(sessionLookup(request)).catch((error: unknown) => {
    // Better Auth wraps the fault ("Failed to get session"); the cause is thrown so a database outage is answered
    // as one (503 and Retry-After) by the code that knows a D1 error.
    throw error instanceof Error && error.cause instanceof Error ? error.cause : error;
  });
  return session?.user ? session : null;
}

export async function getSessionUser(request: Request): Promise<SessionUser | null> {
  const session = await readSession(request);
  if (!session) return null;
  const { id, email, name } = session.user;
  const user: SessionUser = { id, email, name: name ?? null };
  // View As counts only for an admin, and only where their own power would: on a request Access let through. Without
  // Access the admin is themselves again, and the admin pages' guards send them through it.
  if (hasViewAsCookie(request) && isAdminAddress(env, email)) {
    const viewAs = await readViewAs(env, request, session.session.id);
    if (viewAs && (await adminAccessOk(env, request))) user.viewAs = viewAs;
  }
  return user;
}

// The 403 for a signed-in user without the grant a page needs, logged as OWASP `authz_fail` with what was missing
// (never who asked: the line carries the request's path and id only).
export function forbidden(request: Request, need: string): Response {
  logEvent(
    OWASP_EVENTS.authorizationFailure,
    { ...requestFields(request, { status: 403 }), need },
    { level: "warn" },
  );
  return new Response("Forbidden", { status: 403 });
}

/** A data-access refusal as the route's response: 403 for a missing grant, 404 for a missing row, any other error rethrown. */
export function refuse(error: unknown, request: Request, need: string): never {
  if (error instanceof ForbiddenError) throw forbidden(request, need);
  if (error instanceof NotFoundError) throw new Response("Not found", { status: 404 });
  throw error;
}

// A signed-out visitor goes to sign-in, with the page they asked for as `next` when it is a member page, so signing in
// brings them back to it.
export async function requireUser(request: Request): Promise<SessionUser> {
  const user = await getSessionUser(request);
  if (!user) throw redirect(signInUrl(request));
  return user;
}

function signInUrl(request: Request): string {
  const url = new URL(request.url);
  const next = memberNext(`${url.pathname.replace(/\.data$/, "")}${url.search}`);
  return next ? `${SIGN_IN_PATH}?next=${encodeURIComponent(next)}` : SIGN_IN_PATH;
}

/**
 * The one rule for an admin's power: it counts only on a request Cloudflare Access let through, whatever the page. On any
 * other, an admin is a member like anyone else, with the chair, reviewer, and judge roles they were granted, so a
 * sign-in alone never opens another person's record. The admin area's guards (below) send an admin through Access instead.
 */
export async function withAccess(request: Request, actor: Actor): Promise<Actor> {
  if (!isAdmin(actor) || (await adminAccessOk(env, request))) return actor;
  return { ...actor, grants: actor.grants.filter((grant) => grant.role !== "admin") };
}

/** A signed-in user and what they may do on this request (withAccess), read fresh every time. */
export async function requireActor(request: Request) {
  const { user, actor } = await requireRoster(request);
  return { user, actor: await withAccess(request, actor) };
}

/** A signed-in user as the rosters name them, an admin before Access included: only for a guard that then asks for Access. */
export async function requireRoster(request: Request) {
  const user = await requireUser(request);
  return { user, actor: await getActor(env, user) };
}

// Require a platform admin: ADMIN_EMAIL or a CO_OWNER_EMAILS address, read on every request
// (getActor), so someone taken off the list stops being admin at once. Signed-out
// users go to sign-in; signed-in non-admins get a 403; an admin without
// Cloudflare Access's cookie goes through Access first (access.server.ts).
export async function requireAdmin(request: Request): Promise<AdminContext> {
  return asAdmin(request, await requireRoster(request));
}

// requireAdmin for a loader that already read the actor this request: the same checks, without reading it again.
export async function asAdmin(request: Request, signedIn: AdminContext): Promise<AdminContext> {
  if (!isAdmin(signedIn.actor)) {
    throw forbidden(request, "admin");
  }
  await requireAdminAccess(request);
  return signedIn;
}

// Require one part of the admin area: an admin, or a current officer an admin gave that area to (the Branch Officers
// admin page). An officer signs in like anyone else; an admin still comes through Access.
export async function requireArea(
  request: Request,
  area: OfficerArea,
  editionId?: string,
): Promise<AdminContext> {
  const { user, actor } = await requireRoster(request);
  if (!can(actor, area, editionId)) throw forbidden(request, "admin");
  if (isAdmin(actor)) await requireAdminAccess(request);
  return { user, actor };
}

// Require anyone who may enter the admin area at all: an admin, a current officer with at least one area, or a chair of
// some meeting. For the pages every one of them may read (Features); a page that changes something needs the narrower guard.
export async function requireAdminEntry(request: Request): Promise<AdminContext> {
  const { user, actor } = await requireRoster(request);
  if (!isOfficer(actor) && !isChairAnywhere(actor)) throw forbidden(request, "admin");
  if (isAdmin(actor)) await requireAdminAccess(request);
  return { user, actor };
}

export async function requireAdminAccess(request: Request) {
  if (!(await adminAccessOk(env, request))) throw accessSignIn(request);
}

// Require a chair of the meeting (or an admin, who chairs every meeting). Signed-out users go to sign-in;
// others without the grant get a 403.
export async function requireChair(request: Request, editionId: string): Promise<ChairContext> {
  const { user, actor } = await requireRoster(request);
  if (!isChair(actor, editionId)) {
    throw forbidden(request, "chair");
  }
  // An admin always comes through Access.
  if (isAdmin(actor)) await requireAdminAccess(request);
  return { user, actor };
}

// requireChair for an edition page's loader: also the data access and the edition's id and name.
export async function requireChairEdition(request: Request, editionId: string) {
  const { actor } = await requireChair(request, editionId);
  const da = getDataAccess(env);
  const { id, name, status, abstractsPublicAt } = await orNotFound(
    da.editions.getById(actor, editionId),
  );
  return { actor, da, edition: { id, name, status, abstractsPublicAt } };
}

// Require whoever gives a meeting's roles (givesRoles): an admin, or in a test meeting a chair of it.
export async function requireRoleGiver(request: Request, editionId: string): Promise<AdminContext> {
  const { user, actor } = await requireRoster(request);
  if (!givesRoles(actor, editionId)) throw forbidden(request, "admin");
  if (isAdmin(actor)) await requireAdminAccess(request);
  return { user, actor };
}

// requireArea for an edition page's loader: also the data access and the edition.
export async function requireAreaEdition(request: Request, area: OfficerArea, editionId: string) {
  const { actor } = await requireArea(request, area, editionId);
  const da = getDataAccess(env);
  return { actor, da, edition: await orNotFound(da.editions.getById(actor, editionId)) };
}

// Require someone who may read a meeting's own page (its overview): a chair of it, an officer given Meetings or
// Registrations, or an admin. What the page lets them change is checked again by each action.
export async function requireMeetingRead(
  request: Request,
  editionId: string,
): Promise<AdminContext> {
  const { user, actor } = await requireRoster(request);
  if (!readsMeeting(actor, editionId)) throw forbidden(request, "chair");
  if (isAdmin(actor)) await requireAdminAccess(request);
  return { user, actor };
}

// Require someone who runs the meeting's registrations: a chair of it, an officer given Registrations, or an admin.
export async function requireRegistrations(
  request: Request,
  editionId: string,
): Promise<AdminContext> {
  const { user, actor } = await requireRoster(request);
  if (!runsRegistrations(actor, editionId)) throw forbidden(request, "chair");
  if (isAdmin(actor)) await requireAdminAccess(request);
  return { user, actor };
}

// requireRegistrations for an edition page's loader: also the data access and the edition's id and name.
export async function requireRegistrationsEdition(request: Request, editionId: string) {
  const { actor } = await requireRegistrations(request, editionId);
  const da = getDataAccess(env);
  const { id, name } = await orNotFound(da.editions.getById(actor, editionId));
  return { actor, da, edition: { id, name } };
}

// requireChair for an edition page's action: also the data access, the posted form and its intent.
export async function requireChairForm(request: Request, editionId: string) {
  const { actor } = await requireChair(request, editionId);
  const da = getDataAccess(env);
  const form = await readForm(request, FORM_LIMIT);
  return { actor, da, form, intent: String(form.get("intent") ?? "") };
}

export async function getUserContext(request: Request): Promise<UserContext> {
  const user = await getSessionUser(request);
  if (!user)
    return {
      user: null,
      actor: null,
      isAdmin: false,
      isReviewer: false,
      isJudge: false,
      isChair: false,
      areas: [],
      chairOf: [],
    };
  const actor = await getActor(env, user);
  return {
    user,
    actor: await withAccess(request, actor),
    isAdmin: isAdmin(actor),
    isReviewer: isReviewerAnywhere(actor),
    isJudge: isJudgeAnywhere(actor),
    isChair: isChairAnywhere(actor),
    areas: actor.areas ?? [],
    chairOf: actor.grants.flatMap((g) => (g.role === "chair" && g.editionId ? [g.editionId] : [])),
  };
}
