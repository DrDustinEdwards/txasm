/** What one registration is paying for, a line each: the registration type, then every add-on, in cents. */
export function lineItems(row: {
  categoryLabel: string;
  totalCents: number;
  items: Array<{ label: string; quantity: number; amountCents: number }>;
}): Array<{ label: string; cents: number }> {
  const addons = row.items.map((item) => ({
    label: item.quantity === 1 ? item.label : `${item.quantity} × ${item.label}`,
    cents: item.amountCents * item.quantity,
  }));
  const attendance = row.totalCents - addons.reduce((sum, line) => sum + line.cents, 0);
  return [{ label: row.categoryLabel, cents: attendance }, ...addons];
}
