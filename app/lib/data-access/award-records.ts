// A meeting's judging result recorded as an award: the chair picks the award and the placement on the results page, and
// a recipient row per presenter is copied from the abstract (name, institution, mentor, level and format, meeting), so nobody
// retypes a name that the certificates then match against.
import { spaceSlashes } from "../format";
import { and, asc, eq, sql } from "drizzle-orm";
import { inList } from "@dustinedwards/site-runtime/d1";
import * as schema from "../../db/schema";
import { awardCompetition, awardFits } from "../award-competition";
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
import { maybeSameMeeting } from "./award-recipients";
import { insertUnless } from "./insert-unless";
import { closedAt, loadEntries, loadSheetTotals } from "./judging-facts";
import { refuseOwnAbstract } from "./own-abstract";
import { sameName } from "./people-names";

/** The longest placement the form takes ("1st", "Honorable mention"). */
export const PLACEMENT_MAX = 60;

/** An abstract's presenting authors, or its first author when none is marked, each with the institutions printed for them. */
async function presentersOf(db: DB, abstractId: string) {
  const [authors, printed] = await Promise.all([
    db.query.author.findMany({
      where: eq(schema.author.abstractId, abstractId),
      orderBy: asc(schema.author.ordinal),
    }),
    db
      .select({
        institution: schema.affiliation.institution,
        authorId: schema.authorAffiliation.authorId,
      })
      .from(schema.affiliation)
      .leftJoin(
        schema.authorAffiliation,
        eq(schema.authorAffiliation.affiliationId, schema.affiliation.id),
      )
      .where(eq(schema.affiliation.abstractId, abstractId))
      .orderBy(asc(schema.affiliation.ordinal)),
  ]);
  const named = authors.filter((a) => a.firstName.trim() || a.lastName.trim());
  // Only an author marked as presenting: the first author is not taken for the winner when no one is marked.
  return named
    .filter((a) => a.isPresenting)
    .map((a) => {
      const own = printed.filter((p) => p.authorId === a.id);
      // With no affiliation ticked, a presenter is taken to be at every institution on the abstract.
      const institutions = (own.length > 0 ? own : printed).map((p) => p.institution);
      return {
        name: `${a.firstName} ${a.lastName}`.trim(),
        institutions: [...new Set(institutions)],
      };
    });
}

const alreadyRecorded = () =>
  new AlreadyExistsError("This presentation is already recorded for that award.");

export function createAwardRecords(db: DB) {
  return {
    /**
     * For the results page: every award to choose from, with the level and format it is for (awardFits), and the awards
     * each listed entry is already recorded as.
     */
    async forResults(actor: Actor, editionId: string, abstractIds: string[]) {
      if (!isChair(actor, editionId)) throw new ForbiddenError();
      const [awards, rows] = await Promise.all([
        db
          .select()
          .from(schema.award)
          .orderBy(asc(schema.award.sortOrder), asc(schema.award.name))
          .then((list) =>
            list.map((award) => {
              const { level, format } = awardCompetition(award);
              return { id: award.id, name: award.name, level, format };
            }),
          ),
        abstractIds.length === 0
          ? []
          : db
              .selectDistinct({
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
     * Records a competition entry's presenters as recipients of an award. A chair of the meeting (or an admin); never on
     * the chair's own abstract; only once judging is closed, for an entry a judge scored, under an award for its level
     * and format; each presenter is recorded once per award and entry.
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
      // A record is public at once and keeps its placement, so it waits for the scores to stop moving.
      if (!(await closedAt(db, input.editionId))) {
        throw new ValidationError("Close judging before recording an award.");
      }
      const [sheets, totals] = await Promise.all([
        db.query.judgeAssignment.findMany({
          columns: { id: true },
          where: eq(schema.judgeAssignment.abstractId, entry.id),
        }),
        loadSheetTotals(db, input.editionId),
      ]);
      if (!sheets.some((sheet) => totals.total(sheet.id, entry.format) !== null)) {
        throw new ValidationError(
          "No judge scored this presentation, so it has no result to record.",
        );
      }
      const [award, edition, abstract, presenters] = await Promise.all([
        db.query.award.findFirst({ where: eq(schema.award.id, input.awardId) }),
        db.query.edition.findFirst({ where: eq(schema.edition.id, input.editionId) }),
        db.query.abstract.findFirst({
          columns: { mentorName: true },
          where: eq(schema.abstract.id, entry.id),
        }),
        presentersOf(db, entry.id),
      ]);
      if (!award) throw new ValidationError("Choose an award.");
      if (!awardFits(awardCompetition(award), entry)) {
        throw new ValidationError(
          `The ${award.name} is for another level or format. Choose an award that fits this presentation.`,
        );
      }
      if (!edition) throw new NotFoundError();
      if (presenters.length === 0) {
        throw new ValidationError("This abstract has no presenting author.");
      }
      const year = String(edition.year);
      const listed = (
        await db.query.awardRecipient.findMany({
          columns: { abstractId: true, editionId: true, personName: true },
          where: and(
            eq(schema.awardRecipient.awardId, award.id),
            eq(schema.awardRecipient.year, year),
          ),
        })
      ).filter((row) => maybeSameMeeting(row.editionId, edition.id));
      // A presenter already there for this entry, or typed in by hand with no entry, is not entered twice. The same
      // person's other winning entry under the award is its own record.
      const here = listed.filter((row) => !row.abstractId || row.abstractId === entry.id);
      const missing =
        here.filter((row) => row.abstractId === entry.id).length >= presenters.length
          ? []
          : presenters.filter((p) => !here.some((row) => sameName(row.personName, p.name)));
      if (missing.length === 0) {
        throw alreadyRecorded();
      }
      const { awardRecipient } = schema;
      const added = await insertUnless(
        db,
        awardRecipient,
        missing.map((presenter) => ({
          awardId: award.id,
          editionId: edition.id,
          abstractId: entry.id,
          year,
          // Posters are placed by topic (judging-groups.ts), so the topic is what a place is in.
          category:
            entry.format === "poster"
              ? entry.category
              : competitionGroupLabel(entry.level, entry.format),
          placement: placement || null,
          personName: presenter.name,
          institution: spaceSlashes(presenter.institutions.join("; ") || null),
          mentor: spaceSlashes(abstract?.mentorName?.trim() || null),
          sortOrder: 0,
        })),
        sql`select 1 from ${awardRecipient} where ${awardRecipient.awardId} = ${award.id} and ${awardRecipient.abstractId} = ${entry.id} and ${awardRecipient.personName} = json_extract(value, '$.personName') union all select 1 where not exists (select 1 from judging_round where edition_id = ${edition.id} and closed_at is not null)`,
      );
      // Judging was reopened, or someone else recorded it, while this was being read.
      if (added.length === 0) {
        if (!(await closedAt(db, input.editionId))) {
          throw new ValidationError("Close judging before recording an award.");
        }
        throw alreadyRecorded();
      }
      return { awardSlug: award.slug, awardName: award.name };
    },
  };
}
