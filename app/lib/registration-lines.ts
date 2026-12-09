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
