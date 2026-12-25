/** How one add-on reads in a list: its name, with the count in front when there is more than one. */
function itemLabel(item: { label: string; quantity: number }): string {
  return item.quantity === 1 ? item.label : `${item.quantity} × ${item.label}`;
}

/** What one registration bought, as one line: the registration type, then every add-on. */
export function boughtLine(row: {
  categoryLabel: string;
  items: Array<{ label: string; quantity: number }>;
}): string {
  return [row.categoryLabel, ...row.items.map(itemLabel)].join(", ");
}

/** What one registration is paying for, a line each: the registration type, then every add-on, in cents. */
export function lineItems(row: {
  categoryLabel: string;
  totalCents: number;
  items: Array<{ label: string; quantity: number; amountCents: number }>;
}): Array<{ label: string; cents: number }> {
  const addons = row.items.map((item) => ({
    label: itemLabel(item),
    cents: item.amountCents * item.quantity,
  }));
  const attendance = row.totalCents - addons.reduce((sum, line) => sum + line.cents, 0);
  return [{ label: row.categoryLabel, cents: attendance }, ...addons];
}

/** One line of a registration's history, as the organizers' page and the change page both say it. */
export function changeLine(
  change: {
    kind: string;
    amountCents: number;
    fromText: string | null;
    toText: string | null;
    fromTotalCents: number | null;
    toTotalCents: number | null;
    note?: string | null;
    actorRole: "registrant" | "organizer" | null;
  },
  money: (cents: number) => string,
): string {
  const by = change.actorRole === "organizer" ? "an organizer" : "the registrant";
  const cents = Math.abs(change.amountCents);
  if (change.kind === "refund") return `Refund of ${money(cents)} recorded by ${by}.`;
  if (change.kind === "waiver") {
    return `${money(cents)} of the price forgiven by ${by}, because that refund was not owed back.`;
  }
  const names = change.fromText && change.toText ? `${change.fromText} to ${change.toText}` : "";
  if (change.kind === "transfer") return `Handed over${names && `: ${names},`} by ${by}.`;
  const totals =
    change.fromTotalCents !== null && change.toTotalCents !== null
      ? `${money(change.fromTotalCents)} to ${money(change.toTotalCents)}`
      : "";
  const what =
    change.fromText === change.toText
      ? `Total changed from ${totals}`
      : `Changed from ${names}${totals && ` (${totals})`}`;
  return `${what} by ${by}.${change.note ? ` Reason: ${change.note}.` : ""}`;
}
