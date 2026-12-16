// The History page's documents are the published documents of category "other", told apart by the slug each is saved
// under: a letterhead's slug starts "letterhead-", another branch's newsletter's "other-branches-", and anything else
// is a written history. Safe on both sides of the server boundary.
export type HistoryGroup = "histories" | "letterheads" | "branches";

export function historyGroup(slug: string): HistoryGroup {
  if (slug.startsWith("letterhead-")) return "letterheads";
  if (slug.startsWith("other-branches-")) return "branches";
  return "histories";
}
