// The database's own rules, written as triggers: a column that holds one of a short list of words, a price that is not
// negative, a score inside its scale. SQLite cannot add a CHECK to a table that exists without rebuilding it (copying the
// rows into a new table), and a rebuild is a contract migration that blocks automatic deploys, so each rule is a pair of
// BEFORE INSERT and BEFORE UPDATE triggers that abort the statement instead. Nothing is rewritten and no row is read.
//
// Rules cover new writes only. A row already in the table that breaks a rule stays as it is and keeps working: an update
// that does not change the constrained column is let through. `--violations` prints a query that lists existing rows
// that break a rule, to run before the deploy (docs/cutover.md).
//
//   npx tsx scripts/db-constraints.ts               the migration SQL (drizzle/0061_check_triggers.sql is this, exactly; LATER_STEPS has a flag for each later one)
//   npx tsx scripts/db-constraints.ts --violations  queries listing each rule some row breaks
//
// The word lists come from the Drizzle schema (every text column with an enum, every boolean), so a new value added to
// the schema needs a migration that adds triggers for it (a LATER_STEPS entry); tests/constraints.test.ts fails until it
// is. The money, count and score rules are the list at the end of this file.
import { is } from "drizzle-orm";
import { getTableConfig, SQLiteTable } from "drizzle-orm/sqlite-core";
import * as schema from "../../db/schema";

export interface Rule {
  table: string;
  /** A short name, used in the error text. */
  name: string;
  /** The columns the rule reads: an update that changes none of them cannot break it. */
  columns: string[];
  /** SQL over NEW.<column>; true or unknown (NULL) passes, false aborts. */
  expr: string;
}

const quote = (value: string) => `'${value.replace(/'/g, "''")}'`;
const ident = (name: string) => `\`${name}\``;

function schemaRules(): Rule[] {
  const rules: Rule[] = [];
  const tables = new Set<SQLiteTable>();
  for (const value of Object.values(schema)) if (is(value, SQLiteTable)) tables.add(value);
  for (const table of tables) {
    const config = getTableConfig(table);
    for (const column of config.columns) {
      let list: string | null = null;
      if (column.enumValues && column.enumValues.length > 0) {
        list = column.enumValues.map(quote).join(", ");
      } else if (column.columnType === "SQLiteBoolean") {
        list = "0, 1";
      }
      if (!list) continue;
      const test = `NEW.${ident(column.name)} IN (${list})`;
      rules.push({
        table: config.name,
        name: `${column.name} is one of ${list.replace(/'/g, "")}`,
        columns: [column.name],
        expr: column.notNull ? test : `NEW.${ident(column.name)} IS NULL OR ${test}`,
      });
    }
  }
  return rules;
}

// What the access layer already enforces, as the database's last word. Prices are cents, whole and not negative, and at
// most $10,000 (MAX_FEE_CENTS in registration-fees.ts); a judge's score is inside its rubric's scale (rubrics.ts).
const MAX_FEE_CENTS = 1_000_000;
const MAX_FEE_CAPACITY = 100_000;
const cents = (table: string, column: string, nullable = false): Rule => ({
  table,
  name: `${column} is a whole number of cents, zero or more`,
  columns: [column],
  expr: `${nullable ? `NEW.${ident(column)} IS NULL OR ` : ""}(typeof(NEW.${ident(column)}) = 'integer' AND NEW.${ident(column)} >= 0)`,
});

function moneyAndScoreRules(): Rule[] {
  return [
    cents("registration_category", "amount_cents"),
    cents("registration_category", "early_amount_cents", true),
    {
      table: "registration_category",
      name: "the price is $10,000 or less",
      columns: ["amount_cents"],
      expr: `NEW.amount_cents <= ${MAX_FEE_CENTS}`,
    },
    {
      table: "registration_category",
      name: "an early price is lower than the price and comes with its end date, and neither is set alone",
      columns: ["amount_cents", "early_amount_cents", "early_until"],
      expr: "(NEW.early_amount_cents IS NULL AND NEW.early_until IS NULL) OR (NEW.early_amount_cents IS NOT NULL AND NEW.early_until IS NOT NULL AND NEW.early_amount_cents < NEW.amount_cents)",
    },
    {
      table: "registration_category",
      name: `a limit is a whole number from 1 to ${MAX_FEE_CAPACITY}, or none`,
      columns: ["capacity"],
      expr: `NEW.capacity IS NULL OR (typeof(NEW.capacity) = 'integer' AND NEW.capacity BETWEEN 1 AND ${MAX_FEE_CAPACITY})`,
    },
    cents("registration", "total_cents"),
    {
      table: "registration_category",
      name: "a Real Payment fee belongs to a test meeting",
      columns: ["real_payment", "edition_id"],
      expr: "NEW.real_payment = 0 OR EXISTS (SELECT 1 FROM edition WHERE id = NEW.edition_id AND is_test = 1)",
    },
    {
      table: "registration_entry",
      name: "amount_cents is a whole number of cents",
      columns: ["amount_cents"],
      expr: "typeof(NEW.amount_cents) = 'integer'",
    },
    {
      table: "registration",
      name: "balance_cents is a whole number of cents, or none",
      columns: ["balance_cents"],
      expr: "NEW.balance_cents IS NULL OR typeof(NEW.balance_cents) = 'integer'",
    },
    cents("payment", "refunded_cents"),
    cents("payment_refund", "amount_cents"),
    cents("payment", "fee_cents", true),
    cents("payment", "net_cents", true),
    cents("payment_dispute", "amount_cents", true),
    cents("payment_dispute", "returned_cents"),
    cents("unmatched_payment_event", "amount_cents", true),
    cents("registration_item", "amount_cents"),
    {
      table: "registration_item",
      name: "quantity is a whole number of 1 or more",
      columns: ["quantity"],
      expr: "typeof(NEW.quantity) = 'integer' AND NEW.quantity >= 1",
    },
    cents("payment", "amount_cents"),
    cents("meeting_plan", "registration_cents", true),
    {
      table: "meeting_plan",
      name: "people is a whole number of 1 or more, or none",
      columns: ["people"],
      expr: "NEW.people IS NULL OR (typeof(NEW.people) = 'integer' AND NEW.people >= 1)",
    },
    {
      table: "meeting_plan",
      name: "tax_bps is a whole number from 0 to 10000, or none",
      columns: ["tax_bps"],
      expr: "NEW.tax_bps IS NULL OR (typeof(NEW.tax_bps) = 'integer' AND NEW.tax_bps BETWEEN 0 AND 10000)",
    },
    {
      table: "plan_budget_line",
      name: "quantity is a whole number of 0 or more, or none",
      columns: ["quantity"],
      expr: "NEW.quantity IS NULL OR (typeof(NEW.quantity) = 'integer' AND NEW.quantity >= 0)",
    },
    cents("plan_budget_line", "unit_cents", true),
    cents("plan_budget_line", "actual_cents", true),
    cents("payment", "captured_cents", true),
    cents("payment_registration", "amount_cents"),
    {
      table: "membership",
      name: "only a line of the membership list can lack a person",
      columns: ["kind", "person_id"],
      expr: "NEW.kind = 'list' OR NEW.person_id IS NOT NULL",
    },
    {
      table: "membership",
      name: "a line of the membership list has its batch, names and address",
      columns: ["kind", "batch", "given_name", "family_name", "email"],
      expr: "NEW.kind <> 'list' OR (NEW.batch IS NOT NULL AND NEW.given_name IS NOT NULL AND NEW.family_name IS NOT NULL AND NEW.email IS NOT NULL)",
    },
    {
      table: "judging_score",
      name: "a score is inside its rubric's scale",
      columns: ["score", "item_id"],
      expr: "typeof(NEW.score) = 'integer' AND NEW.score BETWEEN (SELECT CASE rubric WHEN 'oral' THEN 0 ELSE 1 END FROM judging_item WHERE id = NEW.item_id) AND (SELECT CASE rubric WHEN 'oral' THEN 6 ELSE 5 END FROM judging_item WHERE id = NEW.item_id)",
    },
  ];
}

export function constraintRules(): Rule[] {
  return [...schemaRules(), ...moneyAndScoreRules()];
}

const listFlag = (column: string): Rule => ({
  table: "member_list_entry",
  name: `${column} is one of 0, 1`,
  columns: [column],
  expr: `NEW.${ident(column)} IN (0, 1)`,
});

// Rules the schema gained after 0061 was written: a table's triggers are fixed when its migration runs and dropping one is
// a contract migration, so each later migration adds another pair, named with its suffix, and the earlier files stay
// exactly what they printed. A null list is a whole new table. `flag` is the script's option that prints the step.
type LaterColumns = Record<string, string[] | null>;
interface LaterStep {
  file: string;
  flag: string;
  suffix: string;
  columns: LaterColumns;
  /** Rules for a table the schema no longer has, written out so the step still prints what its file holds. */
  retired?: Rule[];
}
export const LATER_STEPS: LaterStep[] = [
  {
    file: "0067_people_check_triggers.sql",
    flag: "--later",
    suffix: "_later",
    columns: {
      award: ["for_students"],
      contact_import: null,
      person_email: ["source", "preferred"],
    },
  },
  {
    file: "0073_flows_check_triggers.sql",
    flag: "--flows",
    suffix: "_flows",
    columns: {
      edition: ["hide_authors_from_reviewers"],
      platform_settings: ["refunds_end_at_early_deadline"],
    },
  },
  {
    file: "0080_entry_check_triggers.sql",
    flag: "--change",
    suffix: "_paid",
    columns: {
      registration: ["balance_cents"],
      registration_entry: null,
      payment: ["refunded_cents"],
    },
  },
  {
    file: "0082_refund_check_triggers.sql",
    flag: "--refunds",
    suffix: "_refunds",
    columns: { payment_refund: null },
  },
  {
    file: "0084_held_check_triggers.sql",
    flag: "--held",
    suffix: "_held",
    columns: { registration: ["held_by_attendee"] },
  },
  {
    file: "0087_dispute_check_triggers.sql",
    flag: "--disputes",
    suffix: "_disputes",
    columns: {
      payment: ["fee_cents", "net_cents"],
      payment_dispute: null,
      unmatched_payment_event: null,
    },
  },
  {
    file: "0090_test_meeting.sql",
    flag: "--test-meeting",
    suffix: "_test_meeting",
    columns: {
      edition: ["is_test"],
      registration_category: ["real_payment"],
      payment: ["is_test", "pretend"],
    },
  },
  // The list's own table, folded into membership by 0117: these two printed its triggers.
  {
    file: "0092_member_list.sql",
    flag: "--member-list",
    suffix: "_member_list",
    columns: {},
    retired: [listFlag("email_added"), listFlag("person_created")],
  },
  {
    file: "0094_member_list_spelling_added.sql",
    flag: "--spelling",
    suffix: "_spelling",
    columns: {},
    retired: [listFlag("spelling_added")],
  },
  {
    file: "0095_archive_charts.sql",
    flag: "--charts",
    suffix: "_charts",
    columns: { platform_settings: ["show_archive_charts"] },
  },
  {
    file: "0097_abstract_approvals.sql",
    flag: "--approvals",
    suffix: "_approvals",
    columns: { abstract: ["approvals_confirmed"] },
  },
  {
    file: "0099_judging_rubrics.sql",
    flag: "--rubrics",
    suffix: "_rubrics",
    columns: {
      award: ["competition_level", "competition_format"],
      judging_item: null,
      judging_score: null,
    },
  },
  {
    file: "0100_meeting_plan.sql",
    flag: "--planning",
    suffix: "_planning",
    columns: {
      meeting_plan: null,
      plan_budget_line: null,
      invited_speaker: ["invitation"],
      program_session: ["moderator_invitation"],
    },
  },
  // 0117 rebuilt membership as the one membership table, so all of its triggers are made there.
  {
    file: "0117_one_membership_table.sql",
    flag: "--membership",
    suffix: "",
    columns: { membership: null },
  },
  {
    file: "0118_sponsor_levels.sql",
    flag: "--sponsor",
    suffix: "_sponsor",
    columns: { registration_category: ["sponsor"] },
  },
];
const inColumns = (columns: LaterColumns, rule: Rule) => {
  const later = columns[rule.table];
  return later === null || (later !== undefined && later.some((c) => rule.columns.includes(c)));
};

// A word list that grew after 0061: its triggers were fixed when 0061 ran, so the only way to let a new word in is to
// drop the table's pair and make it again (a contract migration, which a person applies: see WIDENED_ABSTRACT_LEVELS).
const LEVELS_AT_0061 = [
  "undergraduate",
  "graduate",
  "education",
  "high_school",
  "postdoctoral",
  "staff",
  "fellow",
  "faculty",
];
const isAbstractLevel = (rule: Rule) => rule.table === "abstract" && rule.columns[0] === "level";
const levelRuleAt0061 = (rule: Rule): Rule => {
  const list = LEVELS_AT_0061.map(quote).join(", ");
  return {
    ...rule,
    name: `level is one of ${list.replace(/'/g, "")}`,
    expr: `NEW.${ident("level")} IS NULL OR NEW.${ident("level")} IN (${list})`,
  };
};

// Rules 0061 wrote for tables and columns the schema no longer has (dropped by 0106, 0109 and 0116, or rebuilt by 0117), kept so the generator
// still prints 0061 exactly. They are not in constraintRules(), so the violation queries do not ask for what is gone.
const DROPPED_SINCE_0061: Rule[] = [
  {
    table: "membership",
    name: "kind is one of registration, dues",
    columns: ["kind"],
    expr: "NEW.`kind` IN ('registration', 'dues')",
  },
  {
    table: "judging_criterion",
    name: "section is one of content, presentation",
    columns: ["section"],
    expr: "NEW.`section` IN ('content', 'presentation')",
  },
  {
    table: "judge_score",
    name: "a score is a whole number from 1 to 5",
    columns: ["score"],
    expr: "typeof(NEW.score) = 'integer' AND NEW.score BETWEEN 1 AND 5",
  },
  {
    table: "person",
    name: "hidden is one of 0, 1",
    columns: ["hidden"],
    expr: "NEW.`hidden` IN (0, 1)",
  },
  {
    table: "rubric_criterion",
    name: "active is one of 0, 1",
    columns: ["active"],
    expr: "NEW.`active` IN (0, 1)",
  },
  {
    table: "rubric_criterion",
    name: "the scale runs up from its minimum",
    columns: ["scale_min", "scale_max"],
    expr: "NEW.scale_min < NEW.scale_max",
  },
  {
    table: "review_score",
    name: "a score is inside its criterion's scale",
    columns: ["score", "criterion_id"],
    expr: "typeof(NEW.score) = 'integer' AND NEW.score BETWEEN (SELECT scale_min FROM rubric_criterion WHERE id = NEW.criterion_id) AND (SELECT scale_max FROM rubric_criterion WHERE id = NEW.criterion_id)",
  },
];

/** The rules as 0061 wrote them. */
export const rulesAt0061 = (): Rule[] => [
  ...constraintRules()
    .filter((rule) => !LATER_STEPS.some((step) => inColumns(step.columns, rule)))
    .map((rule) => (isAbstractLevel(rule) ? levelRuleAt0061(rule) : rule)),
  ...DROPPED_SINCE_0061,
];

/**
 * 0098: the abstract table's original pair of triggers made again with the level list as it stands now (post_baccalaureate
 * added). The later pairs on the table (approvals) stay.
 */
export function widenedAbstractLevelsSql(): string {
  const abstractRules = constraintRules().filter(
    (rule) =>
      rule.table === "abstract" && !LATER_STEPS.some((step) => inColumns(step.columns, rule)),
  );
  return `DROP TRIGGER IF EXISTS ${ident("ck_abstract_ins")};\n--> statement-breakpoint\nDROP TRIGGER IF EXISTS ${ident("ck_abstract_upd")};\n--> statement-breakpoint\n${migrationSql(abstractRules)}`;
}

/** The triggers for the rules one later step gained. */
export const laterMigrationSql = ({ suffix, columns, retired = [] }: LaterStep): string =>
  migrationSql(
    [...retired, ...constraintRules().filter((rule) => inColumns(columns, rule))],
    suffix,
  );

function byTable(rules: Rule[]): Map<string, Rule[]> {
  const grouped = new Map<string, Rule[]>();
  for (const rule of rules) grouped.set(rule.table, [...(grouped.get(rule.table) ?? []), rule]);
  return new Map([...grouped].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
}

const refusal = (rule: Rule) => quote(`${rule.table}: ${rule.name}`);

/** The migration: for each table that has rules, one trigger on insert and one on update of the columns they read. */
export function migrationSql(rules: Rule[] = rulesAt0061(), suffix = ""): string {
  const out: string[] = [];
  for (const [table, own] of byTable(rules)) {
    const insert = own
      .map((rule) => `SELECT RAISE(ABORT, ${refusal(rule)}) WHERE NOT (${rule.expr});`)
      .join("\n");
    out.push(
      `CREATE TRIGGER ${ident(`ck_${table}${suffix}_ins`)} BEFORE INSERT ON ${ident(table)} BEGIN\n${insert}\nEND;`,
    );
    const columns = [...new Set(own.flatMap((rule) => rule.columns))];
    const update = own
      .map((rule) => {
        const changed = rule.columns
          .map((c) => `OLD.${ident(c)} IS NOT NEW.${ident(c)}`)
          .join(" OR ");
        return `SELECT RAISE(ABORT, ${refusal(rule)}) WHERE (${changed}) AND NOT (${rule.expr});`;
      })
      .join("\n");
    out.push(
      `CREATE TRIGGER ${ident(`ck_${table}${suffix}_upd`)} BEFORE UPDATE OF ${columns.map(ident).join(", ")} ON ${ident(table)} BEGIN\n${update}\nEND;`,
    );
  }
  return `${out.join("\n--> statement-breakpoint\n")}\n`;
}

/** Queries listing the rules some existing row breaks and how many rows. D1 allows 5 terms in one compound SELECT. */
export function violationQueries(rules: Rule[] = constraintRules()): string[] {
  const parts = rules.map(
    (rule) =>
      `SELECT ${quote(`${rule.table}: ${rule.name}`)} AS rule, COUNT(*) AS rows FROM ${ident(rule.table)} AS t WHERE NOT (${rule.expr.replace(/NEW\./g, "t.")})`,
  );
  const queries: string[] = [];
  for (let i = 0; i < parts.length; i += 5) {
    queries.push(
      `SELECT * FROM (\n${parts.slice(i, i + 5).join("\nUNION ALL\n")}\n) WHERE rows > 0;`,
    );
  }
  return queries;
}
