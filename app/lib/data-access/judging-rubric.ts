// A meeting's two judging rubrics (rubrics.ts): the chair loads the branch's standard items and edits them; judges
// score with them.
import { and, eq, sql } from "drizzle-orm";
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
  ValidationError,
} from "./core";
import { assertJudgingOpen, closedAt, judgingStillOpen, listItems } from "./judging-facts";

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

  /** A chair of the meeting, while judging is open: a closed round's scores keep the rubric they were given under. */
  async function requireEditable(actor: Actor, editionId: string) {
    requireChair(actor, editionId);
    await assertJudgingOpen(db, editionId);
  }

  /** The rubrics judges have started scoring with. */
  async function scoredRubrics(editionId: string) {
    const rows = await db
      .selectDistinct({ rubric: schema.judgingItem.rubric })
      .from(schema.judgingItem)
      .innerJoin(schema.judgingScore, eq(schema.judgingItem.id, schema.judgingScore.itemId))
      .where(eq(schema.judgingItem.editionId, editionId));
    return rows.map((r) => r.rubric);
  }

  // A change after scoring starts would leave sheets that no longer add up alike, or scores that mean something else.
  async function assertNoScores(editionId: string, ...rubrics: AbstractFormat[]) {
    const scored = await scoredRubrics(editionId);
    if (rubrics.some((rubric) => scored.includes(rubric))) {
      throw new ValidationError(
        "Judges have started scoring with this rubric, so only what judges look for can still change.",
      );
    }
  }

  async function itemFor(actor: Actor, itemId: string) {
    const row = await db.query.judgingItem.findFirst({
      where: eq(schema.judgingItem.id, itemId),
    });
    if (!row) throw new NotFoundError();
    await requireEditable(actor, row.editionId);
    return row;
  }

  return {
    /** Both rubrics, for the chair who edits them and the judges who score with them. */
    async criteria(actor: Actor, editionId: string) {
      if (!isChair(actor, editionId) && !isJudge(actor, editionId)) throw new ForbiddenError();
      return listItems(db, editionId);
    },

    /** What the chair can no longer change: everything once judging is closed, and most of a rubric with scores. */
    async rubricLocks(actor: Actor, editionId: string) {
      requireChair(actor, editionId);
      const [closed, scored] = await Promise.all([
        closedAt(db, editionId),
        scoredRubrics(editionId),
      ]);
      return { closed: !!closed, scored };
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
      await requireEditable(actor, editionId);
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
      const { description: _description, ...fixed } = values;
      const { rubric, section, label, levels } = row;
      if (JSON.stringify(fixed) !== JSON.stringify({ rubric, section, label, levels })) {
        await assertNoScores(row.editionId, rubric, values.rubric);
      }
      await db.update(schema.judgingItem).set(values).where(eq(schema.judgingItem.id, itemId));
    },

    async removeCriterion(actor: Actor, itemId: string) {
      const row = await itemFor(actor, itemId);
      await assertNoScores(row.editionId, row.rubric);
      await db
        .delete(schema.judgingItem)
        .where(and(eq(schema.judgingItem.id, itemId), judgingStillOpen(row.editionId)));
    },

    /** The branch's standard items, into whichever rubric is still empty. */
    async loadDefaultRubric(actor: Actor, editionId: string) {
      await requireEditable(actor, editionId);
      const items = RUBRIC_KINDS.flatMap((rubric) =>
        STANDARD_RUBRICS[rubric].map((item, sortOrder) => ({
          id: crypto.randomUUID(),
          rubric,
          ...item,
          sortOrder,
        })),
      );
      // One statement finds the empty rubrics and fills them, so two loads at once cannot both write.
      const added = await db.all(sql`
        INSERT INTO judging_item
          (id, edition_id, rubric, section, label, description, levels, sort_order, created_at)
        SELECT value ->> 'id', ${editionId}, value ->> 'rubric', value ->> 'section', value ->> 'label',
          value ->> 'description', value ->> 'levels', value ->> 'sortOrder', ${Date.now()}
        FROM json_each(${JSON.stringify(items)})
        WHERE value ->> 'rubric' NOT IN
          (SELECT rubric FROM judging_item WHERE edition_id = ${editionId})
        RETURNING id`);
      if (added.length === 0) throw new ValidationError("This meeting already has both rubrics.");
    },
  };
}
