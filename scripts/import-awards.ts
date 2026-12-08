// Awards import seed script: scripts/seed-data/awards.json is the reviewable source, and seeding inserts it through
// the data-access layer so the same sanitization and validation run as for live admin edits.
//
//   npm run import:awards -- --parse    refresh the dataset from the live txasm.org pages (needs network; recipients are
//                                       replaced, definitions kept; review before seeding)
//   npm run import:awards [-- <file>]   seed LOCAL D1; idempotent per award slug (an existing award is kept and only missing recipients are added)
//
// Remote is deliberately not supported: getPlatformProxy against a remote binding has silently hit local before.
// Production is seeded later through `wrangler d1 execute txasm --remote`.

import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { argv, exit } from "node:process";
import { getPlatformProxy } from "wrangler";
import {
  NotFoundError,
  ValidationError,
  getDataAccess,
  getMeetingImporter,
  type Actor,
} from "../app/lib/data-access";
import { parseRecipientsFromHtml, type DatasetRecipient } from "./award-lines";

const DEFAULT_DATA_PATH = "scripts/seed-data/awards.json";
const LIVE_BASE_URL = "https://txasm.org";

// A recipient as the file and the database both name it: year, category, placement and printed name.
const recipientKey = (
  year: string,
  category: string | null | undefined,
  placement: string | null | undefined,
  name: string,
) => [year, category ?? "", placement ?? "", name.trim().toLowerCase()].join("|");

interface DatasetAward {
  slug: string;
  name: string;
  namesakeBio?: string | null;
  description?: string | null;
  recipients?: DatasetRecipient[];
}

interface Dataset {
  _note?: string;
  awards: DatasetAward[];
}

async function runParse(dataPath: string): Promise<void> {
  const raw = readFileSync(dataPath, "utf8");
  const data = JSON.parse(raw) as Dataset;
  console.log(`Parsing ${data.awards.length} live award pages...`);

  for (const award of data.awards) {
    const url = `${LIVE_BASE_URL}/${award.slug}/`;
    try {
      const response = await fetch(url);
      if (!response.ok) {
        console.log(`  ${award.slug}: HTTP ${response.status}, kept existing`);
        continue;
      }
      const html = await response.text();
      const parsed = parseRecipientsFromHtml(html);
      // A 200 that parses to nothing (changed markup, an error page served as
      // 200) must not wipe the reviewed recipients.
      if (parsed.length === 0) {
        console.log(`  ${award.slug}: 0 recipients parsed, kept existing`);
        continue;
      }
      award.recipients = parsed;
      console.log(`  ${award.slug}: ${parsed.length} recipients parsed`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.log(`  ${award.slug}: fetch failed (${message}), kept existing`);
    }
  }

  writeFileSync(dataPath, `${JSON.stringify(data, null, 2)}\n`, "utf8");
  console.log(
    `Wrote ${dataPath}. Review the diff before seeding; run without --parse to seed local D1.`,
  );
}

async function runSeed(dataPath: string): Promise<void> {
  const raw = readFileSync(dataPath, "utf8");
  const data = JSON.parse(raw) as Dataset;
  if (!Array.isArray(data.awards)) {
    console.error("The dataset must have an awards array.");
    exit(1);
  }

  const proxy = await getPlatformProxy<Env>({});
  const env = proxy.env;

  const summary = {
    awardsCreated: 0,
    awardsKept: 0,
    recipientsCreated: 0,
    perAward: [] as Array<{ slug: string; recipients: number }>,
    failures: [] as Array<{ slug: string; error: string }>,
  };

  try {
    const da = getDataAccess(env);
    const systemUserId = await getMeetingImporter(env).ensureSystemUser();
    const actor: Actor = {
      userId: systemUserId,
      grants: [{ role: "admin", editionId: null }],
    };

    for (let i = 0; i < data.awards.length; i += 1) {
      const award = data.awards[i];
      try {
        // Idempotency without losing work: an existing award is kept (its people, abstract links and every hand
        // correction stay) and only the recipients the file has and the award lacks are added. A re-run converges
        // on the file's recipients without replacing any row.
        let awardId: string;
        let known = new Set<string>();
        try {
          const existing = await da.awards.getBySlug(award.slug);
          awardId = existing.award.id;
          known = new Set(
            existing.years.flatMap((y) =>
              y.categories.flatMap((c) =>
                c.recipients.map((r) =>
                  recipientKey(r.year, r.category, r.placement, r.personName),
                ),
              ),
            ),
          );
          summary.awardsKept += 1;
        } catch (error) {
          if (!(error instanceof NotFoundError)) throw error;
          const created = await da.awards.create(actor, {
            slug: award.slug,
            name: award.name,
            namesakeBio: award.namesakeBio ?? null,
            description: award.description ?? null,
            sortOrder: i,
          });
          awardId = created.id;
          summary.awardsCreated += 1;
        }

        let recipientCount = 0;
        const recipients = Array.isArray(award.recipients) ? award.recipients : [];
        for (let r = 0; r < recipients.length; r += 1) {
          const recipient = recipients[r];
          const key = recipientKey(
            recipient.year,
            recipient.category,
            recipient.placement,
            recipient.personName,
          );
          if (known.has(key)) continue;
          known.add(key);
          await da.awardRecipients.create(actor, {
            awardId,
            year: recipient.year,
            category: recipient.category ?? null,
            placement: recipient.placement ?? null,
            personName: recipient.personName,
            institution: recipient.institution ?? null,
            mentor: recipient.mentor ?? null,
            sortOrder: r,
          });
          summary.recipientsCreated += 1;
          recipientCount += 1;
        }
        summary.perAward.push({ slug: award.slug, recipients: recipientCount });
      } catch (error) {
        const message =
          error instanceof ValidationError || error instanceof Error
            ? error.message
            : String(error);
        summary.failures.push({ slug: award.slug, error: message });
      }
    }
  } finally {
    await proxy.dispose();
  }

  console.log("");
  console.log("Awards import summary (local D1)");
  console.log(`  awards created:   ${summary.awardsCreated}`);
  console.log(`  awards kept:      ${summary.awardsKept}`);
  console.log(`  recipients:       ${summary.recipientsCreated}`);
  for (const row of summary.perAward) {
    console.log(`    ${row.slug}: ${row.recipients}`);
  }
  console.log(`  awards failed:    ${summary.failures.length}`);
  for (const failure of summary.failures) {
    console.log(`    ${failure.slug}: ${failure.error}`);
  }
}

async function main() {
  const args = argv.slice(2);
  if (args.includes("--remote")) {
    console.error(
      "Remote seeding is not supported here. Seed production through the wrangler d1 execute --remote channel once the dataset is reviewed.",
    );
    exit(1);
  }
  const parse = args.includes("--parse");
  const dataPath = resolve(args.find((a) => !a.startsWith("--")) ?? DEFAULT_DATA_PATH);

  if (parse) {
    await runParse(dataPath);
  } else {
    await runSeed(dataPath);
  }
}

main().catch((error) => {
  console.error(error);
  exit(1);
});
