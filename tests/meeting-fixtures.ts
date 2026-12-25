import { getMeetingImporter, type Actor } from "../app/lib/data-access";
import type { openTestData } from "./d1";

// An archived meeting and accepted abstracts with their authors, for the people tests (matching, imports, profiles).
type Data = Awaited<ReturnType<typeof openTestData>>["da"];

export async function archivedMeeting(
  env: Env,
  slug: string,
  year: number,
  startsAt: number | null,
) {
  const importer = getMeetingImporter(env);
  const systemUser = await importer.ensureSystemUser();
  const actor = { userId: systemUser, grants: [{ role: "admin", editionId: null }] } as Actor;
  const edition = await importer.createArchivedEdition(actor, {
    slug,
    name: `${year} spring`,
    season: "spring",
    year,
    status: "archived",
    meetingStartsAt: startsAt === null ? null : new Date(startsAt),
    meetingEndsAt: null,
    venueName: null,
    city: null,
  });
  return { importer, actor, edition };
}

/** An accepted abstract; the first author presents. */
export async function acceptedAbstract(
  da: Data,
  m: Awaited<ReturnType<typeof archivedMeeting>>,
  title: string,
  authors: [string, string][],
  level: "faculty" | "graduate" | null = null,
) {
  const created = await m.importer.createAcceptedAbstract(m.actor, {
    editionId: m.edition.id,
    submitterId: m.actor.userId,
    title,
    body: "Text.",
    level,
    format: "poster",
    categoryId: null,
    code: null,
  });
  await da.abstracts.update(
    m.actor,
    created.id,
    {},
    {
      affiliations: [{ institution: "Rice University" }],
      authors: authors.map(([firstName, lastName], i) => ({
        firstName,
        lastName,
        isPresenting: i === 0,
        affiliationOrdinals: [1],
      })),
    },
  );
  return created.id;
}
