import { DEFAULT_CURRENCY } from "./vocab";

// The figures over a meeting's registrations that the Registrations page and the meeting overview both show, worked
// out in one place so a tile and the page it links to can never disagree.
type Row = {
  status: string;
  currency: string;
  totalCents: number;
  paidCents: number;
  balanceCents: number;
  checkedInAt: Date | null;
  refundDue: boolean;
  paidTwice: boolean;
  refundOwedCents: number;
};

/** Whether a registration is owed money back: canceled after paying, charged twice, or paid past its price. */
export const owesRefund = (row: Pick<Row, "refundDue" | "paidTwice" | "refundOwedCents">) =>
  row.refundDue || row.paidTwice || row.refundOwedCents > 0;

export function summarizeRegistrations(all: readonly Row[]) {
  const active = all.filter((row) => row.status === "active");
  const owing = active.filter((row) => row.balanceCents > 0);
  const sumOf = (list: readonly Row[], cents: (row: Row) => number) =>
    list.reduce((total, row) => total + cents(row), 0);
  return {
    currency: all[0]?.currency ?? DEFAULT_CURRENCY,
    registered: all.length,
    active: active.length,
    // Money kept from, or still owed to, a canceled registration was received too.
    received: sumOf(all, (row) => row.paidCents),
    billed: sumOf(active, (row) => row.totalCents),
    owing: owing.length,
    owed: sumOf(owing, (row) => row.balanceCents),
    arrived: active.filter((row) => row.checkedInAt).length,
    refundsDue: all.filter(owesRefund).length,
  };
}
