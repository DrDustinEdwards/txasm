// What a batch of mail came to, and how a page says it. Pure, so a page that sends in several batches can add them up.

export interface OutreachResult {
  sent: number;
  /** Sends made while email is off: the log has them, nobody received them. */
  notSent: number;
  failed: number;
  /** Mailed by another click since the batch was chosen. */
  skipped: number;
  firstError?: string;
}

export const NOTHING_SENT: OutreachResult = { sent: 0, notSent: 0, failed: 0, skipped: 0 };

export const addResults = (a: OutreachResult, b: OutreachResult): OutreachResult => ({
  sent: a.sent + b.sent,
  notSent: a.notSent + b.notSent,
  failed: a.failed + b.failed,
  skipped: a.skipped + b.skipped,
  firstError: a.firstError ?? b.firstError,
});

/** What a batch came to, in the words of the status line. */
export function outreachSummary(result: OutreachResult, skipped = 0): string {
  const parts: string[] = [];
  if (result.sent > 0) parts.push(`Emailed ${result.sent}.`);
  if (result.notSent > 0) {
    parts.push(
      `${result.notSent} not sent: email is switched off, so each is in the sent log only.`,
    );
  }
  if (result.failed > 0) {
    parts.push(`${result.failed} could not be sent (${result.firstError ?? "unknown"}).`);
  }
  skipped += result.skipped;
  if (skipped > 0) parts.push(`${skipped} skipped, already emailed in the last 12 hours.`);
  return parts.join(" ") || "Nobody to email.";
}
