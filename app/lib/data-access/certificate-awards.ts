// What an award certificate is printed from: each recipient the meeting names, with the award, the topic it takes and
// the presentation that won; and who signs when the chair names no one.
import { and, asc, desc, eq, gt, inArray, isNull, lte, or, sql } from "drizzle-orm";
import { htmlToText } from "@drdustinedwards/site-helpers/text";
import * as schema from "../../db/schema";
import { awardCompetition } from "../award-competition";
import { awardPlaceWords, presentationWords } from "../certificate-wording";
import { meetingDay } from "../format";
import type { DB } from "./core";

export interface AwardFace {
  /** The award's full name. */
  name: string;
  /** The topic line under the name (Medical Microbiology), if the award takes one. */
  categoryLine: string | null;
  /** "First Place", if the recipient is placed. */
  place: string | null;
  /** Whether it is given for a presentation, which the default sentence describes. */
  presents: boolean;
}

export async function awardRecipientsOf(db: DB, editionId: string) {
  const rows = await db
    .select({
      id: schema.awardRecipient.id,
      personName: schema.awardRecipient.personName,
      placement: schema.awardRecipient.placement,
      category: schema.awardRecipient.category,
      personId: schema.awardRecipient.personId,
      abstractId: schema.awardRecipient.abstractId,
      award: schema.award.name,
      description: schema.award.description,
      competitionLevel: schema.award.competitionLevel,
      competitionFormat: schema.award.competitionFormat,
      categoryLine: schema.award.categoryLine,
      level: schema.abstract.level,
      format: schema.abstract.format,
    })
    .from(schema.awardRecipient)
    .innerJoin(schema.award, eq(schema.award.id, schema.awardRecipient.awardId))
    .leftJoin(schema.abstract, eq(schema.abstract.id, schema.awardRecipient.abstractId))
    .where(eq(schema.awardRecipient.editionId, editionId))
    .orderBy(
      schema.award.sortOrder,
      schema.awardRecipient.sortOrder,
      schema.awardRecipient.placement,
    );
  return rows.map((row) => {
    const takes = awardCompetition(row);
    const presents =
      takes.format !== null || /presentation/i.test(htmlToText(row.description ?? ""));
    // A linked abstract describes the win only for a presentation award: a mentor's or a service award's recipient may
    // be linked to an abstract they only co-wrote.
    const words = presentationWords(
      presents ? (row.format ?? takes.format) : null,
      presents ? (row.level ?? takes.level) : null,
    );
    const face: AwardFace = {
      name: row.award,
      // A poster is placed in its own topic, which its recipient row names (award-records.ts).
      categoryLine:
        takes.categoryLine ??
        ((row.format ?? takes.format) === "poster" && presents ? row.category : null),
      place: awardPlaceWords(row.placement),
      presents,
    };
    return { row, face, words };
  });
}

/**
 * The name of the president whose term covers the meeting, or null when no officer record does. A term runs July 1 of
 * its start year to June 30 of its end year; a serving officer may have no end year yet. A meeting with no date is
 * placed by its season, spring before July and fall after.
 */
export async function meetingPresident(
  db: DB,
  edition: Pick<typeof schema.edition.$inferSelect, "meetingStartsAt" | "season" | "year">,
): Promise<string | null> {
  const day = meetingDay(edition.meetingStartsAt);
  // The year the July-to-June term year holding the meeting began.
  const year = day
    ? Number(day.slice(0, 4)) - (Number(day.slice(5, 7)) < 7 ? 1 : 0)
    : edition.year - (edition.season === "spring" ? 1 : 0);
  const { section, role, name, termStart, termEnd, sortOrder } = schema.branchOfficer;
  const [officer] = await db
    .select({ name })
    .from(schema.branchOfficer)
    .where(
      and(
        inArray(section, ["officer", "past"]),
        sql`lower(trim(${role})) = 'president'`,
        lte(termStart, year),
        or(gt(termEnd, year), and(eq(section, "officer"), isNull(termEnd))),
      ),
    )
    .orderBy(desc(termStart), asc(section), asc(sortOrder))
    .limit(1);
  return officer?.name?.trim() || null;
}
