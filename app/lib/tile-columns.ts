/**
 * How many columns a block of `count` tiles takes where at most `max` fit: the count that leaves the last row fullest,
 * and never one tile alone on the last row (a count of one more than a multiple of the columns), unless every choice
 * does that. Two or more columns only; one column is the answer for a single tile.
 */
export function tileColumns(count: number, max: number): number {
  if (count <= 1) return 1;
  if (count <= max) return count;
  let best = 0;
  let bestEmpty = Infinity;
  for (let columns = max; columns >= 2; columns -= 1) {
    const rest = count % columns;
    if (rest === 1) continue;
    const empty = rest === 0 ? 0 : columns - rest;
    if (empty < bestEmpty) {
      best = columns;
      bestEmpty = empty;
    }
  }
  return best || max;
}

/** The widest each step may be: a phone's two, three, four, then the block's own maximum on a wide screen. */
export function tileSteps(count: number, widest: number) {
  return {
    narrow: tileColumns(count, Math.min(2, widest)),
    mid: tileColumns(count, Math.min(3, widest)),
    wide: tileColumns(count, Math.min(4, widest)),
    full: tileColumns(count, widest),
  };
}

/** How many columns the last tile spans: the whole row when it would otherwise stand alone on it, else one. */
export function lastSpan(count: number, columns: number): number {
  return columns > 1 && count % columns === 1 ? columns : 1;
}
