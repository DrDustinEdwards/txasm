// The data of a meeting's Registration Information page (routes/registration.tsx for the next meeting,
// routes/registration-archive.tsx for the others, as the old site had them): when and where, the fees and deadlines
// from the database, and the meeting's own text, a Carrel page named for it (registration-2027-spring) that holds its
// questions, contacts and hotel. The page moves with the meeting: /registration while it is the next one, its own
// address once it has passed.
import { formatMoney } from "@dustinedwards/site-runtime/money";
import type { PublishedPage } from "./data-access/pages";
import { getDataAccess, refundDeadline, registrationWindow, submissionWindow } from "./data-access";
import { publicEditionSummary } from "./data-access/public-abstracts";

type Edition = Awaited<ReturnType<ReturnType<typeof getDataAccess>["editions"]["get"]>>;

/** The Carrel page (and the address once the meeting has passed) of a meeting's registration information. */
const registrationPageSlug = (ed: Pick<Edition, "year" | "season">) =>
  `registration-${ed.year}-${ed.season}`;

/** The meeting an address such as registration-2026-spring names, as its slug (spring-2026), else null. */
export function editionSlugOfRegistration(page: string): string | null {
  const m = /^registration-(\d{4})-(spring|fall)$/.exec(page);
  return m ? `${m[2]}-${m[1]}` : null;
}

/** A past meeting's kept Registration Information address (/registration-2026-spring), or null when it kept neither a
 * page nor fees, the same test routes/registration-archive.tsx answers 404 by. */
export async function keptRegistrationPath(
  da: ReturnType<typeof getDataAccess>,
  edition: Edition,
): Promise<string | null> {
  const slug = registrationPageSlug(edition);
  const [page, fees] = await Promise.all([
    da.pages.published(slug),
    da.registrationCategories.listOpen(edition.id),
  ]);
  return page || fees.some((fee) => fee.kind === "attendance") ? `/${slug}` : null;
}

export async function registrationInfo(
  da: ReturnType<typeof getDataAccess>,
  edition: Edition,
  preview: { slug: string; page: PublishedPage } | null,
) {
  const slug = registrationPageSlug(edition);
  const [page, settings, allFees] = await Promise.all([
    preview?.slug === slug ? preview.page : da.pages.published(slug),
    da.settings.get(),
    da.registrationCategories.listOpen(edition.id),
  ]);
  const fees = allFees.filter((fee) => fee.kind === "attendance");
  // Registration is open only with a fee to pick: a meeting opened before its fees are set is "not open yet".
  const window = registrationWindow(edition);
  return {
    page: page ? { ...page, html: questionsAsAccordion(page.html) } : page,
    meeting: {
      ...publicEditionSummary(edition),
      registration: window === "open" && fees.length === 0 ? "notYet" : window,
      registrationClosesAt: edition.registrationClosesAt,
      submission: submissionWindow(edition),
      submissionDeadline: edition.submissionDeadline,
      wordLimit: edition.abstractWordLimit ?? settings.defaultAbstractWordLimit,
      earlyUntil: refundDeadline(fees),
      fees: fees.map((fee) => ({
        id: fee.id,
        label: fee.label,
        amount: formatMoney(fee.amountCents, fee.currency),
        early:
          fee.earlyAmountCents !== null && fee.earlyAmountCents !== fee.amountCents
            ? formatMoney(fee.earlyAmountCents, fee.currency)
            : null,
      })),
    },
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
