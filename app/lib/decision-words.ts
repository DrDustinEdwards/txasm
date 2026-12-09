// The Decisions page's two rules that its loader, its list and its action share: which abstracts still wait for a
// decision, and what Notify author again tells the chair. Pure, so the tests read them as the page does.

/** An abstract still waiting for a decision: none recorded, and not withdrawn. The tab's count, its list and the
 * bulk-accept set all use this one rule. */
export function isUndecided(abstract: { decision: unknown; status: string }): boolean {
  return !abstract.decision && abstract.status !== "withdrawn";
}

/** What Notify author again did, from the send's own outcome: emailed, not emailed because mail is off, or failed. */
export function notifyMessage(outcome: { sent: boolean; code?: string } | null): string {
  if (outcome?.sent) return "The author was emailed the decision.";
  if (!outcome || outcome.code === "not_configured") {
    return "The author was not emailed: email is off. They see the decision on My Abstracts.";
  }
  return `The email to the author failed (${outcome.code}). They see the decision on My Abstracts.`;
}
