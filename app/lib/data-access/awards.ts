import { slugify } from "@drdustinedwards/site-helpers/slug";
import { and, count, eq, max, min } from "drizzle-orm";
import * as schema from "../../db/schema";
import { isEmptyRichText } from "capsomer/behavior/rich-text-field";
import { sanitizeBody } from "./rich-input";
import {
  type Actor,
  AlreadyExistsError,
  type DB,
  ForbiddenError,
  can,
  NotFoundError,
  ValidationError,
} from "./core";

import {
  type AwardInput,
  type AwardPatch,
  type AwardRecipientView,
  type AwardWithStats,
  type AwardYearGroup,
  CATEGORY_LINE_MAX,
} from "./award-types";
import { recipientsForAward } from "./award-recipients";
import { inRealMeeting } from "./real-only";

// Group flat recipient rows into years, then categories within each year,
// keeping the order they arrive in (newest year first, then the stored sortOrder). A null category
// keeps its own bucket so uncategorized awards render as a plain list.
function groupRecipientsByYear(rows: AwardRecipientView[]): AwardYearGroup[] {
  const years: AwardYearGroup[] = [];
  const yearIndex = new Map<string, AwardYearGroup>();
  for (const row of rows) {
    let group = yearIndex.get(row.year);
    if (!group) {
      group = { year: row.year, categories: [] };
      yearIndex.set(row.year, group);
      years.push(group);
    }
    const key = row.category ?? "";
    let bucket = group.categories.find((c) => (c.category ?? "") === key);
    if (!bucket) {
      bucket = { category: row.category, recipients: [] };
      group.categories.push(bucket);
    }
    bucket.recipients.push(row);
  }
  return years;
}

function sanitizeAwardHtml(value: string | null | undefined): string | null {
  if (value == null) return null;
  const html = sanitizeBody(value);
  return isEmptyRichText(html) ? null : html;
}

export function createAwards(db: DB) {
  return {
    async listAll() {
      return db.select().from(schema.award).orderBy(schema.award.sortOrder, schema.award.name);
    },

    // Every award with how many recipients it has and the earliest and latest year on record, for the public index.
    async listWithStats(): Promise<AwardWithStats[]> {
      const rows = await db
        .select({
          award: schema.award,
          recipientCount: count(schema.awardRecipient.id),
          firstYear: min(schema.awardRecipient.year),
          lastYear: max(schema.awardRecipient.year),
        })
        .from(schema.award)
        .leftJoin(
          schema.awardRecipient,
          and(
            eq(schema.awardRecipient.awardId, schema.award.id),
            inRealMeeting(schema.awardRecipient.editionId),
          ),
        )
        .groupBy(schema.award.id)
        .orderBy(schema.award.sortOrder, schema.award.name);
      return rows.map(({ award, ...stats }) => ({ ...award, ...stats }));
    },

    // The slug an award renamed away from `slug` has now, or null for a slug never renamed (award_slug_redirect).
    // Public: the award route's renameRedirect lookup.
    async renamedSlug(slug: string): Promise<string | null> {
      const [row] = await db
        .select({ slug: schema.award.slug })
        .from(schema.awardSlugRedirect)
        .innerJoin(schema.award, eq(schema.award.id, schema.awardSlugRedirect.awardId))
        .where(eq(schema.awardSlugRedirect.fromSlug, slug))
        .limit(1);
      return row?.slug ?? null;
    },

    async getBySlug(slug: string) {
      const awardRow = await db.query.award.findFirst({
        where: eq(schema.award.slug, slug),
      });
      if (!awardRow) throw new NotFoundError("award not found");
      const rows = (await recipientsForAward(db, awardRow.id)).filter((row) => !row.isTest);
      return { award: awardRow, years: groupRecipientsByYear(rows) };
    },

    async create(actor: Actor, input: AwardInput) {
      if (!can(actor, "awards")) throw new ForbiddenError();
      const slug = slugify(input.slug || input.name || "");
      if (!slug) throw new ValidationError("Award slug is required.");
      const name = input.name.trim();
      if (!name) throw new ValidationError("Award name is required.");
      const existing = await db.query.award.findFirst({
        where: eq(schema.award.slug, slug),
      });
      if (existing) {
        throw new AlreadyExistsError(`An award with slug "${slug}" already exists.`);
      }
      const namesakeBio = sanitizeAwardHtml(input.namesakeBio);
      const description = sanitizeAwardHtml(input.description);
      const [created] = await db
        .insert(schema.award)
        .values({
          slug,
          name,
          namesakeBio,
          description,
          sortOrder: input.sortOrder ?? 0,
          forStudents: input.forStudents ?? true,
        })
        .returning();
      return created;
    },

    async update(actor: Actor, id: string, patch: AwardPatch) {
      if (!can(actor, "awards")) throw new ForbiddenError();
      const row = await db.query.award.findFirst({
        where: eq(schema.award.id, id),
      });
      if (!row) throw new NotFoundError();

      const set: Partial<typeof schema.award.$inferInsert> = {};
      if (patch.slug !== undefined) {
        // Blank is made from the name, as for a new award.
        const slug = slugify(patch.slug || (patch.name ?? row.name));
        if (!slug) throw new ValidationError("Award slug is required.");
        if (slug !== row.slug) {
          const clash = await db.query.award.findFirst({
            where: eq(schema.award.slug, slug),
          });
          if (clash) {
            throw new AlreadyExistsError(`An award with slug "${slug}" already exists.`);
          }
        }
        set.slug = slug;
      }
      if (patch.name !== undefined) {
        const name = patch.name.trim();
        if (!name) throw new ValidationError("Award name is required.");
        set.name = name;
      }
      if (patch.namesakeBio !== undefined) {
        set.namesakeBio = sanitizeAwardHtml(patch.namesakeBio);
      }
      if (patch.description !== undefined) {
        set.description = sanitizeAwardHtml(patch.description);
      }
      if (patch.sortOrder !== undefined) set.sortOrder = patch.sortOrder;
      if (patch.forStudents !== undefined) set.forStudents = patch.forStudents;
      if (patch.competitionLevel !== undefined) set.competitionLevel = patch.competitionLevel;
      if (patch.competitionFormat !== undefined) set.competitionFormat = patch.competitionFormat;
      if (patch.categoryLine !== undefined) {
        const line = patch.categoryLine?.trim() || null;
        if (line && line.length > CATEGORY_LINE_MAX) {
          throw new ValidationError(
            `Keep the certificate's topic line to ${CATEGORY_LINE_MAX} characters or fewer.`,
          );
        }
        set.categoryLine = line;
      }

      if (Object.keys(set).length > 0) {
        const update = db.update(schema.award).set(set).where(eq(schema.award.id, id));
        if (set.slug && set.slug !== row.slug) {
          // A rename keeps the old address answering: the old slug redirects to this award (renamedSlug), and the new
          // slug, now live, is no redirect's any more. One batch, so the award never moves without its redirect.
          await db.batch([
            update,
            db
              .insert(schema.awardSlugRedirect)
              .values({ fromSlug: row.slug, awardId: id })
              .onConflictDoUpdate({
                target: schema.awardSlugRedirect.fromSlug,
                set: { awardId: id },
              }),
            db
              .delete(schema.awardSlugRedirect)
              .where(eq(schema.awardSlugRedirect.fromSlug, set.slug)),
          ]);
        } else {
          await update;
        }
      }
      return db.query.award.findFirst({ where: eq(schema.award.id, id) });
    },

    async remove(actor: Actor, id: string) {
      if (!can(actor, "awards")) throw new ForbiddenError();
      const row = await db.query.award.findFirst({
        where: eq(schema.award.id, id),
      });
      if (!row) throw new NotFoundError();
      // award_recipient.award_id is ON DELETE CASCADE, so recipients go with it.
      await db.delete(schema.award).where(eq(schema.award.id, id));
      return { id };
    },
  };
}
