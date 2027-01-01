// Nightly D1 backup into the BACKUPS bucket (txasm-backups) under backups/json/, by d1-dump's runCheckedBackup: dump
// without the marker, check, mark complete, prune. A failed check throws BackupIncomplete and keeps the objects without
// the marker, so the health age keeps growing. The credential tables are excluded (backup-checks.ts) and d1-dump's
// credential-column check refuses any other credential-like column.
//
// Not backed up: BOOKS' PDFs (made again from each book's Abstract Book page) and the RATE_LIMITER Durable Object
// (losing it only resets limits). The UPLOADS bucket is copied under files/uploads/ by d1-dump's backupFiles.
// A system job with no acting user, it reads the D1 binding directly, never the schema or Drizzle client.
import { createSiteBackup } from "@dustinedwards/d1-dump";
import { logEvent } from "@dustinedwards/site-runtime/log";
import { CREDENTIAL_ALLOW, EXCLUDED_TABLES, REQUIRED_TABLES, siteProblems } from "./backup-checks";

type BackupEnv = Pick<Env, "DB" | "BACKUPS" | "UPLOADS">;

const backup = createSiteBackup<BackupEnv>({
  dump: {
    // Gzipped, and 14 days here: the Amazon copy (capsid-backups) holds the weekly and monthly history.
    compress: true,
    retention: { policy: { daily: 14, weekly: 0, monthly: 0 } },

    exclude: [...EXCLUDED_TABLES],
    credentials: { allow: CREDENTIAL_ALLOW },
    counted: [...REQUIRED_TABLES],
    check: siteProblems,
  },
  // The uploads pass stops itself at three minutes and goes on the next night, inside
  // its job's four-minute timeout (cron.server.ts).
  files: [{ name: "uploads", source: (env) => env.UPLOADS, timeBudgetMs: 180_000 }],
});

export async function runNightlyBackup(env: BackupEnv): Promise<void> {
  const { dump, pruned } = await backup.runBackup(env);
  logEvent("backup_dumped", { run_id: dump.run_id, ...pruned });
}

export async function backupUploads(env: BackupEnv): Promise<void> {
  for (const pass of (await backup.runFilesBackup(env)).files)
    logEvent("files_backed_up", { ...pass });
}

export const backupStatus = (env: BackupEnv) => backup.status(env);
