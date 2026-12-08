// Display helpers for the meetings list and its abstract pages. Dates are UTC so they match what admins entered.

export function venueLine(venueName: string | null, city: string | null): string {
  return [venueName, city]
    .map((p) => (p ? p.trim() : ""))
    .filter((p) => p.length > 0)
    .join(", ");
}

const MONTH = new Intl.DateTimeFormat("en-US", { month: "short", timeZone: "UTC" });
const MONTH_LONG = new Intl.DateTimeFormat("en-US", { month: "long", timeZone: "UTC" });

/** "March 26–28, 2026", "March 31 – April 2, 2026", "March 26, 2026", or "" with no start. */
export function dateRange(start: Date | null, end: Date | null, long = true): string {
  if (!start) return "";
  const fmt = long ? MONTH_LONG : MONTH;
  const sm = fmt.format(start);
  const sd = start.getUTCDate();
  const sy = start.getUTCFullYear();
  if (!end || (end.getUTCDate() === sd && end.getUTCMonth() === start.getUTCMonth())) {
    return `${sm} ${sd}, ${sy}`;
  }
  const em = fmt.format(end);
  const ed = end.getUTCDate();
  const ey = end.getUTCFullYear();
  if (ey !== sy) return `${sm} ${sd}, ${sy} – ${em} ${ed}, ${ey}`;
  if (em === sm) return `${sm} ${sd}–${ed}, ${sy}`;
  return `${sm} ${sd} – ${em} ${ed}, ${sy}`;
}

/** Group newest-first meetings by decade, keeping order. */
export function groupByDecade<T extends { year: number }>(
  meetings: T[],
): Array<{ decade: number; meetings: T[] }> {
  const groups: Array<{ decade: number; meetings: T[] }> = [];
  for (const m of meetings) {
    const decade = Math.floor(m.year / 10) * 10;
    let g = groups[groups.length - 1];
    if (!g || g.decade !== decade) {
      g = { decade, meetings: [] };
      groups.push(g);
    }
    g.meetings.push(m);
  }
  return groups;
}
