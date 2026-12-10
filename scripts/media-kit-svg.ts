// The Media Kit's SVG files, made from public/txasm-logo.svg by string work alone (no browser), so the test can rebuild
// them and compare. Used by build-media-kit.ts and tests/admin-media-kit.test.ts.
//
// The source colors its three groups by class (.b navy, .r red) and carries a prefers-color-scheme block that lightens
// them in dark mode. A downloaded file must look the same everywhere, so every file here has plain fill attributes
// and no <style>.
import { TXASM_MARK_VIEWBOX } from "../app/lib/brand-svg";
import { NAVY, RED, WHITE } from "../app/lib/media-kit";

const NAVY_GROUP = /<g class="b">/g;
const RED_GROUP = /<g class="r"/g;

function recolor(source: string, navy: string, red: string): string {
  const out = source
    .replace(/\n\s*<style>[\s\S]*?<\/style>/, "")
    .replace(NAVY_GROUP, `<g fill="${navy}">`)
    .replace(RED_GROUP, `<g fill="${red}"`);
  if (/class=|<style|prefers-color-scheme/.test(out)) {
    throw new Error("public/txasm-logo.svg has markup the media kit script does not know");
  }
  return out;
}

// The mark is the source's last group: the one red group with no transform.
function markGroup(source: string, fill: string): string {
  const match = source.match(/<g class="r">([\s\S]*?)<\/g>/);
  if (!match) throw new Error("public/txasm-logo.svg has no mark group");
  return `<g fill="${fill}">${match[1]}</g>`;
}

const [MARK_X, MARK_Y, MARK_W, MARK_H] = TXASM_MARK_VIEWBOX.split(" ").map(Number) as [
  number,
  number,
  number,
  number,
];

/** A square viewBox that centers the mark with `pad` (a fraction of the side) clear on every side. */
function squareBox(pad: number): string {
  const side = MARK_H / (1 - 2 * pad);
  const x = MARK_X + MARK_W / 2 - side / 2;
  const y = MARK_Y + MARK_H / 2 - side / 2;
  return [x, y, side, side].map((n) => Number(n.toFixed(3))).join(" ");
}

export const MARK_PNG_PADDING = 0.08;
export const AVATAR_PADDING = 0.2;

export type KitSvgs = {
  logo: string;
  logoWhite: string;
  logoNavy: string;
  mark: string;
  /** The mark centered in a square with clear space, transparent: what the 1024 px mark PNG is drawn from. */
  markSquare: string;
  /** The mark in white on a navy square: what the avatar PNG is drawn from. */
  avatar: string;
};

export function buildSvgs(source: string): KitSvgs {
  const head = '<?xml version="1.0" encoding="UTF-8"?>\n';
  const xmlns = 'xmlns="http://www.w3.org/2000/svg"';
  const markOnly = (fill: string, box: string, label: string) =>
    `${head}<svg ${xmlns} viewBox="${box}" role="img" aria-label="${label}">\n  ${markGroup(source, fill)}\n</svg>\n`;
  const avatarBox = squareBox(AVATAR_PADDING);
  const [ax, ay, aw, ah] = avatarBox.split(" ");
  return {
    logo: recolor(source, NAVY, RED),
    logoWhite: recolor(source, WHITE, WHITE),
    logoNavy: recolor(source, NAVY, NAVY),
    mark: markOnly(RED, TXASM_MARK_VIEWBOX, "TXASM mark"),
    markSquare: markOnly(RED, squareBox(MARK_PNG_PADDING), "TXASM mark"),
    avatar: `${head}<svg ${xmlns} viewBox="${avatarBox}" role="img" aria-label="TXASM mark on navy">\n  <rect x="${ax}" y="${ay}" width="${aw}" height="${ah}" fill="${NAVY}"/>\n  ${markGroup(source, WHITE)}\n</svg>\n`,
  };
}
