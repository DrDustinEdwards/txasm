// The figures of a meeting's budget page: its lines, what the site's own records add to them, and the summary, as text.
import { plural } from "@drdustinedwards/site-helpers/text";
import { formatMoney } from "@dustinedwards/site-runtime/money";
import type { DataAccess } from "./data-access";
import { paymentTotals } from "./payment-list-view";
import { bySection, lineExpected, marginPercent, registrationIncome, sumLines } from "./planning";
import { DEFAULT_CURRENCY } from "./vocab";

type Budget = Awaited<ReturnType<DataAccess["planning"]["budget"]>>;

/** `registrations` and `payments` are null for a person who may not see them. */
export function budgetFigures(
  lines: Budget["lines"],
  pricing: Budget["pricing"],
  registrations: Awaited<ReturnType<DataAccess["registrations"]["listForEdition"]>> | null,
  payments: Awaited<ReturnType<DataAccess["paymentList"]["list"]>> | null,
) {
  const { people, registrationCents, taxBps } = pricing;
  const income = registrations && registrationIncome(registrations);
  const registered = registrations?.filter((row) => row.status === "active").length ?? 0;
  // What PayPal kept from each payment, as the Payments page adds it up.
  const fees = payments
    ? paymentTotals(payments).reduce((total, own) => total + own.feeCents, 0)
    : 0;
  // Until the budget is priced for a number of people, what has come in and is still due stands in for it: not the prices
  // billed, which count a waived one.
  const registrationExpected =
    people !== null && registrationCents !== null
      ? people * registrationCents
      : income && income.received + income.due;
  const of = (kind: "income" | "expense") => lines.filter((line) => line.kind === kind);
  const sums = (own: typeof lines) => sumLines(own, people, taxBps);
  const [incomeSums, expenseSums] = [sums(of("income")), sums(of("expense"))];
  // Without the registration payments an actual income is not the meeting's, so nothing is worked out from one.
  const incomes = {
    expected: incomeSums.expected + (registrationExpected ?? 0),
    actual: income && incomeSums.actual + income.received,
  };
  const expenses = { expected: expenseSums.expected, actual: expenseSums.actual + fees };

  // Amounts arrive as text (the shared money module stays out of the browser), with cents only when some amount has
  // them, so the columns stay narrow on a phone and still line up.
  const amounts = [
    ...lines.flatMap((line) => [lineExpected(line, people), line.actualCents]),
    registrationExpected,
    income?.received,
    income?.due,
    fees,
    expenseSums.tax,
  ];
  const whole = (cents: number | null | undefined) => (cents ?? 0) % 100 === 0;
  const digits = amounts.every(whole) ? 0 : 2;
  const cash = (cents: number) => formatMoney(cents, DEFAULT_CURRENCY, { digits });
  const orNone = (cents: number | null) => (cents === null ? null : cash(cents));
  const price = (cents: number) =>
    formatMoney(cents, DEFAULT_CURRENCY, { digits: whole(cents) ? 0 : 2 });
  const each = (cents: number, among: number | null) =>
    among ? price(Math.round(cents / among)) : null;
  const percent = (share: number | null) => (share === null ? null : `${share}%`);
  const times = (quantity: number | null, unitCents: number | null) => {
    if (unitCents === null || quantity === 1) return null;
    return quantity === null
      ? `${price(unitCents)} for each person`
      : `${quantity.toLocaleString("en-US")} × ${price(unitCents)}`;
  };
  const shown = (kind: "income" | "expense") =>
    bySection(of(kind)).map((group) => {
      const own = sums(group.lines);
      return {
        section: group.section,
        expected: cash(own.subtotal),
        actual: cash(own.actual),
        lines: group.lines.map((line) => ({
          ...line,
          timesText: times(line.quantity ?? people, line.unitCents),
          expectedText: orNone(lineExpected(line, people)),
          actualText: orNone(line.actualCents),
        })),
      };
    });
  const taxRate = taxBps ? `${taxBps / 100}%` : null;
  return {
    empty: lines.length === 0,
    income: shown("income"),
    expenses: shown("expense"),
    sections: [...new Set(lines.flatMap((line) => line.section ?? []))],
    pricing,
    pricedFor: [
      people === null ? null : `Priced for ${plural(people, "person", "people")}`,
      registrationCents === null ? null : `${price(registrationCents)} registration`,
      taxRate && `${taxRate} tax`,
    ].filter((part) => part !== null),
    registered: income && registered,
    registration: {
      expectedText: orNone(registrationExpected),
      actualText: income && cash(income.received),
      notes: [
        people !== null && registrationCents !== null ? times(people, registrationCents) : null,
        income && income.due > 0 ? `${cash(income.due)} still due` : null,
      ].filter((part) => part !== null),
    },
    feesText: fees > 0 ? cash(fees) : null,
    tax: expenseSums.tax
      ? { rate: taxRate, subtotal: cash(expenseSums.subtotal), amount: cash(expenseSums.tax) }
      : null,
    // Each row of the summary: what it is, then the expected and the actual figure.
    summary: [
      ["Income", cash(incomes.expected), orNone(incomes.actual)],
      ["Expenses", cash(expenses.expected), cash(expenses.actual)],
      [
        "Difference",
        cash(incomes.expected - expenses.expected),
        incomes.actual === null ? null : cash(incomes.actual - expenses.actual),
      ],
      [
        "Margin",
        percent(marginPercent(incomes.expected, expenses.expected)),
        incomes.actual === null ? null : percent(marginPercent(incomes.actual, expenses.actual)),
      ],
      ["Cost per Person", each(expenses.expected, people), each(expenses.actual, registered)],
    ] as const,
    totals: {
      income: { expected: cash(incomes.expected), actual: orNone(incomes.actual) },
      expense: { expected: cash(expenses.expected), actual: cash(expenses.actual) },
    },
  };
}
