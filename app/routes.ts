import { type RouteConfig, index, layout, route } from "@react-router/dev/routes";
import { CONFIRM_PATH, SIGN_IN_PATH } from "@dustinedwards/site-runtime/sign-in-path";
import { ADDRESS_CONFIRM_PATH, EMAIL_CONFIRM_PATH, FEED_PATH } from "./lib/site-meta";

export default [
  route("sitemap.xml", "routes/sitemap.ts"),
  // A test meeting's private link: sets the cookie that opens that meeting and moves on (app/lib/test-meeting-access.ts).
  route("test-meeting/:slug/:token", "routes/test-meeting.$slug.$token.ts"),
  route("llms.txt", "routes/llms.ts"),
  route(FEED_PATH.slice(1), "routes/rss.ts"),
  layout("routes/public.layout.tsx", [
    index("routes/home.tsx"),
    route("branch-officers", "routes/branch-officers.tsx"),
    route("awards", "routes/awards.tsx"),
    route("awards/:slug", "routes/awards.$slug.tsx"),
    route("award-nominations", "routes/award-nominations.tsx"),
    route("awardees", "routes/awardees.tsx"),
    route("newsletters", "routes/newsletters.tsx"),
    route("newsletters/:slug", "routes/newsletters.$slug.tsx"),
    route("archive/:category", "routes/archive.$category.tsx"),
    route("archive/:category/:slug", "routes/archive.$category.$slug.tsx"),
    route("history", "routes/history.tsx"),
    route("history/:slug", "routes/history.$slug.tsx"),
    route("archives", "routes/archives.tsx"),
    route("archives/:slug", "routes/archives.$slug.tsx"),
    route("trail", "routes/trail.tsx"),
    route("registration", "routes/registration.tsx"),
    route(":page", "routes/registration-archive.tsx"),
    route("sponsorship", "routes/sponsorship.tsx"),
    route("contact", "routes/contact.tsx"),
    route("accessibility", "routes/accessibility.tsx"),
    route("privacy", "routes/privacy.tsx"),
    // Every other path: 410 for a page removed on purpose, else 404, drawn inside this layout so the header and footer stay.
    route("*", "routes/not-found.tsx"),
    // The private pages (sign-in, account, submission, review): no Web Analytics (site-runtime PRIVATE_PAGE_HEADERS).
    layout("routes/private.layout.tsx", [
      route(SIGN_IN_PATH.slice(1), "routes/login.tsx"),
      route(CONFIRM_PATH.slice(1), "routes/sign-in.confirm.tsx"),
      route("signout", "routes/signout.tsx"),
      route("account", "routes/account.tsx"),
      route(EMAIL_CONFIRM_PATH.slice(1), "routes/account.email.tsx"),
      route(ADDRESS_CONFIRM_PATH.slice(1), "routes/account.address.tsx"),
      route("my/abstracts", "routes/my.abstracts.tsx"),
      route("certificates/:editionId/:kind", "routes/certificates.$editionId.$kind.tsx"),
      route(
        "registrations/:registrationId/receipt",
        "routes/registrations.$registrationId.receipt.tsx",
      ),
      route("my/registrations", "routes/my.registrations.tsx"),
      route(
        "my/registrations/:registrationId/change",
        "routes/my.registrations.$registrationId.change.tsx",
      ),
      route("my/record", "routes/my.record.tsx"),
      route("submit/:slug", "routes/submit.$slug.tsx"),
      route("meetings/:slug/register", "routes/meetings.$slug.register.tsx"),
      route("meetings/:slug/register/payment", "routes/meetings.$slug.register.payment.tsx"),
      route("abstracts/:abstractId", "routes/abstracts.$abstractId.tsx"),
      route("abstracts/:abstractId/edit", "routes/abstracts.$abstractId.edit.tsx"),
      route("review", "routes/review.tsx"),
      route("review/:assignmentId", "routes/review.$assignmentId.tsx"),
      route("judging", "routes/judging.tsx"),
      route("judging/:assignmentId", "routes/judging.$assignmentId.tsx"),
    ]),
    route("meetings", "routes/meetings.tsx"),
    route("abstracts", "routes/abstracts.tsx"),
    route("meetings/:slug", "routes/meetings.$slug.tsx"),
    route("meetings/:slug/calendar.ics", "routes/meetings.$slug.calendar.ts"),
    route("meetings/:slug/program", "routes/meetings.$slug.program.tsx"),
    route("meetings/:slug/abstracts", "routes/meetings.$slug.abstracts.tsx"),
    route("meetings/:slug/abstracts/:ref", "routes/meetings.$slug.abstracts.$ref.tsx"),
    route(
      "meetings/:slug/abstracts/:ref/calendar.ics",
      "routes/meetings.$slug.abstracts.$ref.calendar.ts",
    ),
  ]),
  layout("routes/admin.layout.tsx", [
    route("admin", "routes/admin.tsx"),
    route("chair", "routes/chair.tsx"),
    route("admin/features", "routes/admin.features.tsx"),
    route("admin/guides", "routes/admin.guides.tsx"),
    route("admin/media-kit", "routes/admin.media-kit.tsx"),
    route("admin/settings", "routes/admin.settings.tsx"),
    route("admin/awards", "routes/admin.awards.tsx"),
    route("admin/awards/:slug", "routes/admin.awards.$slug.tsx"),
    route(
      "admin/awards/:slug/recipients/:recipientId",
      "routes/admin.awards.$slug.recipients.$recipientId.tsx",
    ),
    route("admin/documents", "routes/admin.documents.tsx"),
    route("admin/documents/:documentId", "routes/admin.documents.$documentId.tsx"),
    route("admin/messages", "routes/admin.messages.tsx"),
    route("admin/mail", "routes/admin.mail.tsx"),
    route("admin/officers", "routes/admin.officers.tsx"),
    route("admin/officers/:officerId", "routes/admin.officers.$officerId.tsx"),
    route("admin/people", "routes/admin.people.tsx"),
    route("admin/people/review", "routes/admin.people.review.tsx"),
    route("admin/people/schools", "routes/admin.people.schools.tsx"),
    route("admin/people/:id", "routes/admin.people.$id.tsx"),
    route("admin/members", "routes/admin.members.tsx"),
    route("admin/trail", "routes/admin.trail.tsx"),
    route("admin/editions/new", "routes/admin.editions.new.tsx"),
    route("admin/editions/:editionId", "routes/admin.editions.$editionId.tsx"),
    route("admin/editions/:editionId/planning", "routes/admin.editions.$editionId.planning.tsx"),
    route(
      "admin/editions/:editionId/planning/budget",
      "routes/admin.editions.$editionId.planning.budget.tsx",
    ),
    route(
      "admin/editions/:editionId/planning/venue",
      "routes/admin.editions.$editionId.planning.venue.tsx",
    ),
    route("admin/editions/:editionId/settings", "routes/admin.editions.$editionId.settings.tsx"),
    route(
      "admin/editions/:editionId/categories",
      "routes/admin.editions.$editionId.categories.tsx",
    ),
    route(
      "admin/editions/:editionId/categories/:categoryId",
      "routes/admin.editions.$editionId.categories.$categoryId.tsx",
    ),
    route(
      "admin/editions/:editionId/abstract-categories",
      "routes/admin.editions.$editionId.abstract-categories.tsx",
    ),
    route("admin/editions/:editionId/roles", "routes/admin.editions.$editionId.roles.tsx"),
    route("admin/editions/:editionId/people", "routes/admin.editions.$editionId.people.tsx"),
    route(
      "admin/editions/:editionId/registrations",
      "routes/admin.editions.$editionId.registrations.tsx",
    ),
    route("admin/editions/:editionId/payments", "routes/admin.editions.$editionId.payments.tsx"),
    route(
      "admin/editions/:editionId/registrations/new",
      "routes/admin.editions.$editionId.registrations.new.tsx",
    ),
    route(
      "admin/editions/:editionId/registrations/:registrationId",
      "routes/admin.editions.$editionId.registrations.$registrationId.tsx",
    ),
    route(
      "admin/editions/:editionId/registrations/:registrationId/change",
      "routes/admin.editions.$editionId.registrations.$registrationId.change.tsx",
    ),
    route(
      "admin/editions/:editionId/registrations/email",
      "routes/admin.editions.$editionId.registrations.email.tsx",
    ),
    route(
      "admin/editions/:editionId/review/new",
      "routes/admin.editions.$editionId.review.new.tsx",
    ),
    route("admin/editions/:editionId/review", "routes/admin.editions.$editionId.review.tsx"),
    route(
      "admin/editions/:editionId/review/:abstractId",
      "routes/admin.editions.$editionId.review.$abstractId.tsx",
    ),
    route("admin/editions/:editionId/decisions", "routes/admin.editions.$editionId.decisions.tsx"),
    route(
      "admin/editions/:editionId/presenters",
      "routes/admin.editions.$editionId.presenters.tsx",
    ),
    route("admin/editions/:editionId/emails", "routes/admin.editions.$editionId.emails.tsx"),
    route("admin/editions/:editionId/check-in", "routes/admin.editions.$editionId.check-in.tsx"),
    route("admin/editions/:editionId/judging", "routes/admin.editions.$editionId.judging.tsx"),
    route(
      "admin/editions/:editionId/judging/rubric",
      "routes/admin.editions.$editionId.judging.rubric.tsx",
    ),
    route(
      "admin/editions/:editionId/judging/results",
      "routes/admin.editions.$editionId.judging.results.tsx",
    ),
    route("admin/editions/:editionId/book", "routes/admin.editions.$editionId.book.tsx"),
    route(
      "admin/editions/:editionId/certificates",
      "routes/admin.editions.$editionId.certificates.tsx",
    ),
    route("admin/editions/:editionId/badges", "routes/admin.editions.$editionId.badges.tsx"),
    route("admin/editions/:editionId/badges/pdf", "routes/admin.editions.$editionId.badges.pdf.ts"),
    route("admin/editions/:editionId/program", "routes/admin.editions.$editionId.program.tsx"),
    route("admin/editions/:editionId/speakers", "routes/admin.editions.$editionId.speakers.tsx"),
    route("admin/editions/:editionId/sponsors", "routes/admin.editions.$editionId.sponsors.tsx"),
  ]),
  // Where Cloudflare Access sends a platform admin back from (app/lib/access.server.ts).
  route("admin/access", "routes/admin.access.tsx"),
  // The hashed admin list the Access drift check reads. It sits under admin/access, the one path the
  // TXASM admin Access application covers, so a service token reaches it (/admin/access-drift is outside it).
  route("admin/access/drift", "routes/admin.access-drift.ts"),
  // Resource routes: full-document HTML / streamed PDF, no shell chrome.
  route(
    "admin/editions/:editionId/book/preview",
    "routes/admin.editions.$editionId.book.preview.tsx",
  ),
  route(
    "admin/editions/:editionId/book/download",
    "routes/admin.editions.$editionId.book.download.tsx",
  ),
  route(
    "admin/editions/:editionId/program-document/download",
    "routes/admin.editions.$editionId.program-document.download.tsx",
  ),
  route(
    "admin/editions/:editionId/roles/people",
    "routes/admin.editions.$editionId.roles.people.ts",
  ),
  route(
    "admin/editions/:editionId/registrations/export",
    "routes/admin.editions.$editionId.registrations.export.ts",
  ),
  route(
    "admin/editions/:editionId/payments/export",
    "routes/admin.editions.$editionId.payments.export.ts",
  ),
  route("admin/members/export", "routes/admin.members.export.ts"),
  route(
    "admin/editions/:editionId/judging/results/export",
    "routes/admin.editions.$editionId.judging.results.export.ts",
  ),
  route(
    "admin/editions/:editionId/abstracts/export",
    "routes/admin.editions.$editionId.abstracts.export.ts",
  ),
  // The media library's pictures, at their keys, with responsive sizes (app/lib/media/images.ts).
  route("media/*", "routes/media.$.ts"),
  route("documents/:document/inline", "routes/documents.$document.inline.ts"),
  route("documents/:document/download", "routes/documents.$document.download.ts"),
  // Starts and ends an admin's View As (app/routes/view-as.ts).
  route("view-as", "routes/view-as.ts"),
  route("api/institutions", "routes/api.institutions.ts"),
  route("api/auth/*", "routes/api.auth.$.ts"),
  // The admin API txasm Admin (mcp/) calls, behind its own bearer (app/lib/admin-api.server.ts).
  route("api/admin", "routes/api.admin.ts"),
  // The payment provider's webhook: no session, let in by the provider's signature (app/lib/payments).
  route("api/payments/:provider/webhook", "routes/api.payments.$provider.webhook.ts"),
  route("health", "routes/health.ts"),
] satisfies RouteConfig;
