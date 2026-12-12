// A meeting's judging result recorded as an award: the chair picks the award and the placement on the results page, and
// the recipient row is copied from the abstract (presenter, institution, mentor, level and format, meeting), so nobody
// retypes a name that the certificates then match against.
import { spaceSlashes } from "../format";
import { and, asc, eq } from "drizzle-orm";
import { inList } from "@dustinedwards/site-runtime/d1";
import * as schema from "../../db/schema";
import { competitionGroupLabel } from "../vocab";
import {
  type Actor,
  AlreadyExistsError,
  type DB,
  ForbiddenError,
  isChair,
  NotFoundError,
  ValidationError,
} from "./core";
import { loadEntries } from "./judging-facts";
import { refuseOwnAbstract } from "./own-abstract";

/** The longest placement the form takes ("1st", "Honorable mention"). */
export const PLACEMENT_MAX = 60;

export function createAwardRecords(db: DB) {
  return {
    /** For the results page: every award to choose from, and the awards each listed entry is already recorded as. */
    async forResults(actor: Actor, editionId: string, abstractIds: string[]) {
      if (!isChair(actor, editionId)) throw new ForbiddenError();
      const [awards, rows] = await Promise.all([
        db
          .select({ id: schema.award.id, name: schema.award.name })
          .from(schema.award)
          .orderBy(asc(schema.award.sortOrder), asc(schema.award.name)),
        abstractIds.length === 0
          ? []
          : db
              .select({
                abstractId: schema.awardRecipient.abstractId,
                awardName: schema.award.name,
                awardSlug: schema.award.slug,
                placement: schema.awardRecipient.placement,
              })
              .from(schema.awardRecipient)
              .innerJoin(schema.award, eq(schema.award.id, schema.awardRecipient.awardId))
              .where(inList(schema.awardRecipient.abstractId, abstractIds))
              .orderBy(asc(schema.award.sortOrder)),
      ]);
      const recorded: Record<
        string,
        { awardName: string; awardSlug: string; placement: string | null }[]
      > = {};
      for (const { abstractId, ...award } of rows) {
        if (abstractId) (recorded[abstractId] ??= []).push(award);
      }
      return { awards, recorded };
    },

    /**
     * Records a competition entry as a recipient of an award. A chair of the meeting (or an admin); never on the chair's
     * own abstract; the same entry is recorded once per award.
     */
    async recordFromJudging(
      actor: Actor,
      input: { editionId: string; abstractId: string; awardId: string; placement: string },
    ) {
      if (!isChair(actor, input.editionId)) throw new ForbiddenError();
      const placement = input.placement.trim();
      if (placement.length > PLACEMENT_MAX) {
        throw new ValidationError(`Keep the placement to ${PLACEMENT_MAX} characters or fewer.`);
      }
      const [entry] = await loadEntries(db, input.editionId, input.abstractId);
      if (!entry)
        throw new NotFoundError("That presentation is not in this meeting's competition.");
      await refuseOwnAbstract(db, actor, entry.id, "record");
      const [award, edition, abstract, twin] = await Promise.all([
        db.query.award.findFirst({ where: eq(schema.award.id, input.awardId) }),
        db.query.edition.findFirst({ where: eq(schema.edition.id, input.editionId) }),
        db.query.abstract.findFirst({
          columns: { mentorName: true },
          where: eq(schema.abstract.id, entry.id),
        }),
        db.query.edition
          .findFirst({ columns: { year: true }, where: eq(schema.edition.id, input.editionId) })
          .then((ed) =>
            db.query.awardRecipient.findMany({
              columns: { abstractId: true, personName: true },
              where: and(
                eq(schema.awardRecipient.awardId, input.awardId),
                eq(schema.awardRecipient.year, String(ed?.year ?? "")),
              ),
            }),
          ),
      ]);
      if (!award) throw new ValidationError("Choose an award.");
      if (!edition) throw new NotFoundError();
      // The same entry twice, or its presenter already typed in by hand for that award and year, is one win entered twice.
      const presenter = entry.presenter.toLowerCase();
      if (
        twin.some(
          (row) => row.abstractId === entry.id || row.personName.toLowerCase() === presenter,
        )
      ) {
        throw new AlreadyExistsError("This presentation is already recorded for that award.");
      }
      if (!entry.presenter) throw new ValidationError("This abstract has no presenting author.");
      await db.insert(schema.awardRecipient).values({
        awardId: award.id,
        editionId: edition.id,
        abstractId: entry.id,
        year: String(edition.year),
        category: competitionGroupLabel(entry.level, entry.format),
        placement: placement || null,
        personName: entry.presenter,
        institution: spaceSlashes(entry.presenterInstitutions.join("; ") || null),
        mentor: spaceSlashes(abstract?.mentorName?.trim() || null),
      });
      return { awardSlug: award.slug, awardName: award.name };
    },
  };
}
