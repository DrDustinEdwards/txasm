// What an award certificate is printed from: each recipient the meeting names, with the award, the topic it takes and
// the presentation that won; and who signs when the chair names no one.
import { and, asc, eq, sql } from "drizzle-orm";
import { htmlToText } from "@drdustinedwards/site-helpers/text";
import * as schema from "../../db/schema";
import { awardCompetition } from "../award-competition";
import { placeWords, presentationWords } from "../certificate-wording";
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
      categoryLine: takes.categoryLine,
      place: placeWords(row.placement),
      presents,
    };
    return { row, face, words };
  });
}

/** The current president's name from the officer records, or null. */
export async function currentPresident(db: DB): Promise<string | null> {
  const [officer] = await db
    .select({ name: schema.branchOfficer.name })
    .from(schema.branchOfficer)
    .where(
      and(
        eq(schema.branchOfficer.section, "officer"),
        sql`lower(trim(${schema.branchOfficer.role})) = 'president'`,
      ),
    )
    .orderBy(asc(schema.branchOfficer.sortOrder))
    .limit(1);
  return officer?.name?.trim() || null;
}
