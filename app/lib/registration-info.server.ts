// The data of a meeting's Registration Information page (routes/registration.tsx for the next meeting,
// routes/registration-archive.tsx for a Carrel preview; a past meeting's old address goes to its meeting page): when and where, the fees and deadlines
// from the database, and the meeting's own text, a Carrel page named for it (registration-2027-spring) that holds its
// questions, contacts and hotel. The page is /registration while the meeting is the next one.
import { formatMoney } from "@dustinedwards/site-runtime/money";
import type { PublishedPage } from "./data-access/pages";
import { getDataAccess, refundsEndAt, registrationWindow, submissionWindow } from "./data-access";
import { publicEditionSummary } from "./data-access/public-abstracts";
import { abstractsArePublic } from "./data-access/program-model";
import { publicTimeline } from "./meeting-timeline";
import { onlinePayLabel } from "./payments/checkout.server";
import { centralDay, formatDeadline } from "./format";
import { isAttendeeType } from "./fee-types";
import { registrationClosedLine, submissionClosedLine } from "./window-notices";

type Edition = Awaited<ReturnType<ReturnType<typeof getDataAccess>["editions"]["get"]>>;

/** The Carrel page (and the address once the meeting has passed) of a meeting's registration information. */
const registrationPageSlug = (ed: Pick<Edition, "year" | "season">) =>
  `registration-${ed.year}-${ed.season}`;

/** The meeting an address such as registration-2026-spring names, as its slug (spring-2026), else null. */
export function editionSlugOfRegistration(page: string): string | null {
  const m = /^registration-(\d{4})-(spring|fall)$/.exec(page);
  return m ? `${m[2]}-${m[1]}` : null;
}

type Fee = Awaited<
  ReturnType<ReturnType<typeof getDataAccess>["registrationCategories"]["listOpen"]>
>[number];

/** A fee or an add-on as the public table lists it. */
const priceLine = (fee: Fee) => ({
  id: fee.id,
  label: fee.label,
  amount: formatMoney(fee.amountCents, fee.currency),
  early:
    fee.earlyAmountCents !== null && fee.earlyAmountCents !== fee.amountCents
      ? formatMoney(fee.earlyAmountCents, fee.currency)
      : null,
  // Each fee's own early date: fees can end their early price on different days.
  earlyUntil: fee.earlyAmountCents !== null ? fee.earlyUntil : null,
});

/**
 * What the home page and Registration Information both say of a meeting, from its row and its fees: the public dates,
 * and what registering costs while it is open (the Event's offers).
 */
export function publicFacts(edition: Edition, fees: Fee[]) {
  const attendance = fees.filter(isAttendeeType);
  return {
    keyDates: publicTimeline(edition, fees),
    offers:
      registrationWindow(edition) === "open"
        ? attendance.map((fee) => ({
            name: fee.label,
            amountCents: fee.priceCents,
            currency: fee.currency,
            full: fee.full,
          }))
        : [],
  };
}

export async function registrationInfo(
  da: ReturnType<typeof getDataAccess>,
  env: Env,
  edition: Edition,
  preview: { slug: string; page: PublishedPage } | null,
) {
  const slug = registrationPageSlug(edition);
  const [page, settings, allFees, topics, organizers] = await Promise.all([
    preview?.slug === slug ? preview.page : da.pages.published(slug),
    da.settings.get(),
    da.registrationCategories.listOpen(edition.id),
    da.abstractCategories.listForSubmission(edition.id),
    da.roles.listOrganizers(edition.id),
  ]);
  const fees = allFees.filter(isAttendeeType);
  // Registration is open only with a fee to pick: a meeting opened before its fees are set is "not open yet".
  const opened = registrationWindow(edition);
  const window = opened === "open" && fees.length === 0 ? "notYet" : opened;
  const submission = submissionWindow(edition);
  const when = (date: Date) => formatDeadline(date) ?? "";
  // The meeting's calendar file is offered from its first date until its last day is over (Central).
  const lastDay = edition.meetingStartsAt && (edition.meetingEndsAt ?? edition.meetingStartsAt);
  return {
    page: page ? { ...page, html: questionsAsAccordion(page.html) } : page,
    meeting: {
      ...publicEditionSummary(edition),
      ...publicFacts(edition, allFees),
      paymentInstructions: edition.paymentInstructions,
      // Online payment as the register page offers it; null when none is set up or nothing costs money.
      payOnline: allFees.some((fee) => fee.priceCents > 0)
        ? onlinePayLabel(env, edition.isTest)
        : null,
      organizers,
      topics: topics.map((topic) => topic.name),
      // Sponsor levels have their own page; Registration only points to it.
      hasSponsorLevels: allFees.some((fee) => fee.sponsor),
      calendarHref:
        lastDay && centralDay(lastDay) >= centralDay(new Date())
          ? `/meetings/${edition.slug}/calendar.ics`
          : null,
      registration: window,
      // Why a window is not open, with its date when one is set (lib/window-notices.ts); null while it is open.
      registrationNote: window === "open" ? null : registrationClosedLine(edition, window, when),
      registrationClosesAt: edition.registrationClosesAt,
      submission,
      submissionNote:
        submission === "open" ? null : submissionClosedLine(edition, submission, when),
      submissionDeadline: edition.submissionDeadline,
      programOut: edition.status === "scheduled",
      abstractsOut: abstractsArePublic(edition),
      wordLimit: edition.abstractWordLimit ?? settings.defaultAbstractWordLimit,
      refundsEndAt: refundsEndAt(settings, fees),
      fees: fees.map(priceLine),
      // Lodging, meals and the like, each priced per one, so the whole cost is known before signing in.
      addons: allFees.filter((fee) => fee.kind === "addon").map(priceLine),
    },
  };
}

/** The next meeting's sponsor levels for the Sponsorship page, and its register page while registration is open; null
 * when there is no coming meeting or it offers no level. */
export async function sponsorLevels(da: ReturnType<typeof getDataAccess>) {
  const [next] = await da.editions.listUpcoming();
  if (!next) return null;
  const edition = await da.editions.get(next.slug);
  const levels = (await da.registrationCategories.listOpen(edition.id)).filter(
    (fee) => fee.sponsor,
  );
  if (levels.length === 0) return null;
  return {
    meeting: edition.name,
    levels: levels.map((fee) => ({
      id: fee.id,
      label: fee.label,
      description: fee.description,
      price: fee.full ? "Full" : formatMoney(fee.priceCents, fee.currency),
    })),
    registerHref:
      registrationWindow(edition) === "open" && levels.some((fee) => !fee.full)
        ? `/meetings/${edition.slug}/register`
        : null,
  };
}

export type RegistrationInfo = Awaited<ReturnType<typeof registrationInfo>>;

/**
 * The meeting's questions as an accordion (Capsomer's disclosure, card variant, its questions list: native <details>, no script):
 * each h3 the page renders and what follows it up to the next heading become one row, the question its summary.
 * The h2 above them and any text before the first question stay as they are. The row keeps the heading's id, so a
 * link to a question still lands on it.
 */
export function questionsAsAccordion(html: string): string {
  const parts = html.split(/(?=<h[23][\s>])/);
  return parts
    .map((part) => {
      const m = /^<h3([^>]*)>([\s\S]*?)<\/h3>([\s\S]*)$/.exec(part);
      if (!m) return part;
      const id = /\sid="([^"]+)"/.exec(m[1])?.[1];
      // The heading's own anchor link (Prelum's "#") does not belong inside a summary.
      const question = m[2].replace(/<a class="heading-anchor"[\s\S]*?<\/a>/g, "");
      return `<details class="cap-disclosure" data-variant="card"${id ? ` id="${id}"` : ""}><summary>${question}</summary><div class="cap-disclosure-body">${m[3].trim()}</div></details>\n`;
    })
    .join("");
}
