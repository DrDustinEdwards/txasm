// A meeting's two judging rubrics (rubrics.ts): the chair loads the branch's standard items and edits them; judges
// score with them.
import { and, count, eq } from "drizzle-orm";
import { chunked, rowsPerInsert } from "@dustinedwards/site-runtime/d1";
import * as schema from "../../db/schema";
import { RUBRIC_KINDS, RUBRICS, type RubricSection, STANDARD_RUBRICS } from "../rubrics";
import type { AbstractFormat } from "../vocab";
import {
  type Actor,
  type DB,
  ForbiddenError,
  isChair,
  isJudge,
  NotFoundError,
  runBatch,
  ValidationError,
} from "./core";
import { listItems } from "./judging-facts";

export interface ItemInput {
  /** The rubric and the group inside it, as "poster:content". */
  group: string;
  label: string;
  description?: string;
  /** What each score means, one line for each, lowest first; blank for none. */
  levels?: string;
}

function cleanItem(input: ItemInput) {
  const [rubric, section] = input.group.split(":") as [AbstractFormat, RubricSection];
  if (!RUBRIC_KINDS.includes(rubric) || !RUBRICS[rubric].sections.includes(section)) {
    throw new ValidationError("Choose the rubric and group this item belongs to.");
  }
  const label = input.label.trim();
  if (!label) throw new ValidationError("Give the item a name.");
  const levels = (input.levels ?? "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  const { min, max } = RUBRICS[rubric];
  if (levels.length > 0 && levels.length !== max - min + 1) {
    throw new ValidationError(
      `Describe every score from ${min} to ${max}, one line each, or leave the descriptions empty.`,
    );
  }
  return {
    rubric,
    section,
    label,
    description: input.description?.trim() || null,
    levels: levels.length > 0 ? levels : null,
  };
}

export function rubricMethods(db: DB) {
  function requireChair(actor: Actor, editionId: string) {
    if (!isChair(actor, editionId)) throw new ForbiddenError();
  }

  // Adding or removing an item after scoring starts would leave score sheets that no longer add up alike.
  async function assertNoScores(editionId: string, rubric: AbstractFormat) {
    const [{ n }] = await db
      .select({ n: count() })
      .from(schema.judgingScore)
      .innerJoin(schema.judgingItem, eq(schema.judgingItem.id, schema.judgingScore.itemId))
      .where(
        and(eq(schema.judgingItem.editionId, editionId), eq(schema.judgingItem.rubric, rubric)),
      );
    if (n > 0) {
      throw new ValidationError(
        "Judges have started scoring with this rubric, so its items can no longer be added, moved or removed.",
      );
    }
  }

  async function itemFor(actor: Actor, itemId: string) {
    const row = await db.query.judgingItem.findFirst({
      where: eq(schema.judgingItem.id, itemId),
    });
    if (!row) throw new NotFoundError();
    requireChair(actor, row.editionId);
    return row;
  }

  return {
    /** Both rubrics, for the chair who edits them and the judges who score with them. */
    async criteria(actor: Actor, editionId: string) {
      if (!isChair(actor, editionId) && !isJudge(actor, editionId)) throw new ForbiddenError();
      return listItems(db, editionId);
    },

    /** The rubrics as submitters read them before they enter: what each item looks for, no scores. */
    async publicRubric(editionId: string) {
      const rows = await listItems(db, editionId);
      return rows.map((c) => ({
        id: c.id,
        rubric: c.rubric,
        label: c.label,
        description: c.description ?? "",
      }));
    },

    async addCriterion(actor: Actor, editionId: string, input: ItemInput) {
      requireChair(actor, editionId);
      const values = cleanItem(input);
      await assertNoScores(editionId, values.rubric);
      const existing = await listItems(db, editionId, values.rubric);
      await db
        .insert(schema.judgingItem)
        // After the last one, not the count: an item removed earlier leaves a gap the count would reuse.
        .values({
          editionId,
          ...values,
          sortOrder: existing.reduce((top, c) => Math.max(top, c.sortOrder + 1), 0),
        });
    },

    async updateCriterion(actor: Actor, itemId: string, input: ItemInput) {
      const row = await itemFor(actor, itemId);
      const values = cleanItem(input);
      if (values.rubric !== row.rubric) {
        await assertNoScores(row.editionId, row.rubric);
        await assertNoScores(row.editionId, values.rubric);
      }
      await db.update(schema.judgingItem).set(values).where(eq(schema.judgingItem.id, itemId));
    },

    async removeCriterion(actor: Actor, itemId: string) {
      const row = await itemFor(actor, itemId);
      await assertNoScores(row.editionId, row.rubric);
      await db.delete(schema.judgingItem).where(eq(schema.judgingItem.id, itemId));
    },

    /** The branch's standard items, into whichever rubric is still empty. */
    async loadDefaultRubric(actor: Actor, editionId: string) {
      requireChair(actor, editionId);
      const has = new Set((await listItems(db, editionId)).map((c) => c.rubric));
      const rows = RUBRIC_KINDS.filter((kind) => !has.has(kind)).flatMap((rubric) =>
        STANDARD_RUBRICS[rubric].map((item, sortOrder) => ({
          id: crypto.randomUUID(),
          editionId,
          rubric,
          ...item,
          sortOrder,
          createdAt: new Date(),
        })),
      );
      if (rows.length === 0) throw new ValidationError("This meeting already has both rubrics.");
      // An item row binds 9 columns.
      await runBatch(
        db,
        chunked(rows, rowsPerInsert(9)).map((part) => db.insert(schema.judgingItem).values(part)),
      );
    },
  };
}
