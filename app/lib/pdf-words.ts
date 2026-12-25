import { formatDate } from "capsomer/behavior/time";
import { DATE_TIME } from "./format";

/** What a generated PDF's panel says of when it was made, in Central like every other time on the site. */
export function pdfMadeWords(
  at: Date | string | number,
  toRefresh: string,
  abstracts?: number | null,
) {
  const made = `Made ${formatDate(at, DATE_TIME)}`;
  return {
    ready: typeof abstracts === "number" ? `${made}, ${abstracts} abstracts.` : `${made}.`,
    stale: `${made}, before the latest changes. ${toRefresh}`,
  };
}
