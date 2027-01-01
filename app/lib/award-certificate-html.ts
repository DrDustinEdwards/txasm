// The award certificate, after the branch's printed one (US Letter landscape, no border): the branch's name top left and
// the place top right; the award's name with a gold "Award" beside it and the topic line under it; the site's mark at
// lower left; and down the right the achievement lines, the winner, the sentence, the meeting's date and the signature.
// Positions are points from the page's top left. Text too long for its space is set smaller, so nothing runs off the page.
import { escapeHtml } from "@dustinedwards/site-runtime/html";
import {
  awardHeading,
  awardNameParts,
  awardSentence,
  PRESIDENT_TITLE,
} from "./certificate-wording";
import { PARENT_ORGANIZATION, STATE_NAME } from "./brand";
import type { CertificateSettings, Recipient } from "./data-access/certificates";
import { fillText } from "./print-page";

const LATIN_EXT =
  "U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C0, U+2113, U+2C60-2C7F, U+A720-A7FF";

const face = (family: string, file: string, weight: number, style: string, range?: string) =>
  `@font-face { font-family: "${family}"; font-style: ${style}; font-weight: ${weight}; font-display: block; src: url("/fonts/${file}.woff2") format("woff2");${range ? ` unicode-range: ${range};` : ""} }`;

// Fondamento (a calligraphic italic) and Source Serif 4, both under the SIL Open Font License (public/fonts/*-OFL.txt).
const FONTS = [
  face("Fondamento", "fondamento-latin-400-italic", 400, "italic"),
  face("Fondamento", "fondamento-latin-ext-400-italic", 400, "italic", LATIN_EXT),
  face("Source Serif 4", "source-serif-4-latin-400-italic", 400, "italic"),
  face("Source Serif 4", "source-serif-4-latin-ext-400-italic", 400, "italic", LATIN_EXT),
  face("Source Serif 4", "source-serif-4-latin-ext-400-normal", 400, "normal", LATIN_EXT),
  face("Source Serif 4", "source-serif-4-latin-ext-600-normal", 600, "normal", LATIN_EXT),
].join("\n");

export const AWARD_CERTIFICATE_CSS = `
  ${FONTS}
  .award { position: relative; width: 11in; height: 8.5in; overflow: hidden; overflow-wrap: anywhere; break-after: page; color: #000; line-height: 1.2; }
  .award:last-child { break-after: auto; }
  .award > * { position: absolute; margin: 0; }
  .branch { left: 72pt; top: 54pt; font-size: 26pt; font-style: italic; line-height: 30pt; text-transform: uppercase; }
  .calligraphy { font-family: "Fondamento", "Source Serif 4", serif; font-style: italic; }
  .place { left: 440pt; width: 325pt; top: 50pt; font-size: 48pt; text-align: center; white-space: nowrap; }
  .heading { left: 72pt; top: 170pt; display: flex; align-items: baseline; gap: 16pt; font-weight: 600; white-space: nowrap; line-height: 58pt; }
  .heading > .title { min-width: 312pt; }
  .gold { color: #765700; font-weight: 400; font-size: 56pt; line-height: 0; }
  .gold b { font-weight: 400; font-size: 110pt; }
  .topic { left: 72pt; top: 207pt; font-weight: 600; white-space: nowrap; line-height: 58pt; }
  .mark { left: 55pt; top: 287pt; width: 176pt; height: 217pt; }
  .achievement { left: 252pt; width: 468pt; top: 245pt; height: 72pt; line-height: 1.21; text-align: center; white-space: pre-line; text-wrap: balance; }
  .winner { left: 252pt; width: 468pt; top: 319pt; color: #966f00; font-weight: 700; text-align: center; white-space: nowrap; line-height: 52pt; }
  .below { left: 252pt; width: 468pt; top: 388pt; }
  .sentence { min-height: 67pt; margin: 0; line-height: 1.35; white-space: pre-line; text-wrap: pretty; }
  .date { margin: 0; font-size: 16pt; min-height: 55pt; }
  .date span { border-bottom: 0.8pt solid #000; padding-bottom: 1pt; }
  .signatures { display: flex; gap: 24pt; margin-top: 4pt; font-family: Inter, Arial, sans-serif; font-weight: 500; }
  .signature { width: 222pt; border-top: 0.8pt solid #000; padding-top: 4pt; }
  .heading > .wrap { width: 470pt; line-height: 1.1; white-space: normal; text-wrap: balance; align-self: center; }
  .winner.wrap { line-height: 1.1; white-space: normal; text-wrap: balance; }
  .two-lines .heading { top: 149pt; }
  .two-lines .achievement { top: 277pt; }
  .two-lines .winner { top: 351pt; }
  .two-lines .below { top: 420pt; }
  .two-lines .sentence { min-height: 53pt; }
  .two-lines .date { min-height: 44pt; }
  .two-lines .mark { top: 318pt; }
`;

// The rough width of text in ems, a little wide on purpose, so a long line is set small enough for its space.
const emsOf = (text: string) =>
  Array.from(text).reduce(
    (sum, c) =>
      sum +
      (/[ijlIf.,'’:;|!\s()[\]-]/.test(c)
        ? 0.32
        : /[mwMW@%\u{2E80}-\u{3FFFF}]/u.test(c)
          ? 1.06
          : c !== c.toLowerCase() || /\d/.test(c)
            ? 0.75
            : 0.52),
    0,
  );

/** The point size at which the text fits the width on one line, no larger than the design's size. */
export const fitSize = (text: string, design: number, width: number) =>
  Math.min(design, Math.floor((width / Math.max(emsOf(text), 1)) * 10) / 10);

/** How many lines the text takes at a size, breaking between words, or inside a word wider than the line. */
function lineCount(text: string, size: number, width: number) {
  const room = width / size;
  return text.split("\n").reduce((total, line) => {
    let lines = 1;
    let used = 0;
    for (const word of line.split(/(?<=\s)/)) {
      const ems = emsOf(word);
      if (used > 0 && used + ems > room) {
        lines += 1;
        used = 0;
      }
      used += ems;
      while (used > room) {
        lines += 1;
        used -= room;
      }
    }
    return total + lines;
  }, 0);
}

/** The point size at which the text, wrapped to the width, fits the height, no larger than the design's size. */
export function fitBlock(
  text: string,
  design: number,
  box: { width: number; height: number; leading: number },
) {
  let size = design;
  while (size > 1 && lineCount(text, size, box.width) * size * box.leading > box.height) {
    size -= 0.5;
  }
  return size;
}

/** A name's size and class: on one line down to a readable size, then on two. */
function fitName(text: string, design: number, width: number, smallest: number) {
  const size = fitSize(text, design, width);
  const box = { width, height: smallest * 2.2, leading: 1.1 };
  return size >= smallest
    ? { size, wrap: "" }
    : { size: fitBlock(text, smallest, box), wrap: " wrap" };
}

function signature(name: string, title: string) {
  const text = [name.trim(), title.trim()].filter(Boolean).join(", ");
  const size = fitBlock(text, 14, { width: 214, height: 51, leading: 1.2 });
  return `<div class="signature" style="font-size:${size}pt">${escapeHtml(text)}</div>`;
}

// Source Serif sets about a twelfth narrower than emsOf reckons, so its 468-point column counts as 510.
const COLUMN = 510;

export function awardCertificate(
  settings: CertificateSettings,
  recipient: Recipient,
  president: string | null,
): string {
  const award = recipient.award;
  if (!award) return "";
  const { title, award: isAward } = awardNameParts(award.name);
  const heading = fillText(
    settings.awardHeading.trim() || awardHeading(award.presents),
    recipient.values,
  );
  const sentence = fillText(
    settings.awardText.trim() || awardSentence(award.presents, recipient.values.student ?? ""),
    recipient.values,
  );
  const date = recipient.values.dates ?? "";
  const signers = [
    settings.signer1Name.trim()
      ? signature(settings.signer1Name, settings.signer1Title)
      : president
        ? signature(president, PRESIDENT_TITLE)
        : "",
    settings.signer2Name.trim() ? signature(settings.signer2Name, settings.signer2Title) : "",
  ].join("");
  // The "Award" beside the name takes about 200 of the 693 points across.
  const head = fitName(title, 48, isAward ? 470 : 690, 26);
  const winner = fitName(recipient.name, 40, 440, 23);
  const headingSize = fitBlock(heading, 28, { width: COLUMN, height: 72, leading: 1.21 });
  // What the date and the signatures leave of the page, less where a topic line moves everything down.
  const sentenceSize = fitBlock(sentence, 18, {
    width: COLUMN,
    height: award.categoryLine ? 70 : 90,
    leading: 1.35,
  });
  return `<section class="certificate award${award.categoryLine ? " two-lines" : ""}">
  <p class="branch">The ${escapeHtml(STATE_NAME)} Branch<br />${escapeHtml(PARENT_ORGANIZATION).replace(" for ", "<br />for ")}</p>
  ${award.place ? `<p class="place calligraphy" style="font-size:${fitSize(award.place, 48, 320)}pt">${escapeHtml(award.place)}</p>` : ""}
  <div class="heading"><span class="title${head.wrap}" style="font-size:${head.size}pt">${escapeHtml(title)}</span>${isAward ? '<span class="gold calligraphy"><b>A</b>ward</span>' : ""}</div>
  ${award.categoryLine ? `<p class="topic" style="font-size:${fitSize(award.categoryLine, 48, 690)}pt">${escapeHtml(award.categoryLine)}</p>` : ""}
  <img class="mark" src="/txasm-mark.svg" alt="" />
  <p class="achievement" style="font-size:${headingSize}pt">${escapeHtml(heading)}</p>
  <p class="winner calligraphy${winner.wrap}" style="font-size:${winner.size}pt">${escapeHtml(recipient.name)}</p>
  <div class="below">
    <p class="sentence" style="font-size:${sentenceSize}pt">${escapeHtml(sentence)}</p>
    <p class="date">${date ? `<span>${escapeHtml(date)}</span>` : ""}</p>
    ${signers ? `<div class="signatures">${signers}</div>` : ""}
  </div>
</section>`;
}
