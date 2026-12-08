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
    page,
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
