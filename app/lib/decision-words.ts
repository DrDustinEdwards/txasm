// The Decisions page's rules that its loader, its list and its action share: which abstracts still wait for a
// decision or for its email, and what a release and Notify author again tell the chair. Pure, so the tests read them as the page does.

/** An abstract with nothing left to decide: withdrawn, or already accepted or declined (an older meeting's abstracts
 * were loaded with their outcome and no decision row). */
export function isSettled(status: string): boolean {
  return status === "withdrawn" || status === "accepted" || status === "rejected";
}

/** An abstract still waiting for a decision: none recorded, and not settled. The tab's count, its list and the
 * bulk-accept set all use this one rule. */
export function isUndecided(abstract: { decision: unknown; status: string }): boolean {
  return !abstract.decision && !isSettled(abstract.status);
}

/** What Notify author again did, from the send's own outcome: emailed, not emailed (mail is off, or the account was deleted), or failed. */
export function notifyMessage(outcome: { sent: boolean; code?: string } | null): string {
  if (outcome?.sent) return "The author was emailed the decision.";
  if (!outcome || outcome.code === "not_configured") {
    return "The author was not emailed: email is off. They see the decision on My Abstracts.";
  }
  if (outcome.code === "no_mailbox") {
    return "The author was not emailed: their account was deleted.";
  }
  return `The email to the author failed (${outcome.code}). They see the decision on My Abstracts.`;
}

/** How long a claimed send is taken to be still going. */
export const SENDING_MS = 2 * 60 * 1000;

/** The author has not been told: no email went, or a send that marked the decision its own stopped part way. */
export function notTold(decision: { notifyState: string; notifiedAt: Date | null }): boolean {
  const { notifyState, notifiedAt } = decision;
  if (notifyState !== "in_app") return notifyState === "none";
  return !!notifiedAt && Date.now() - notifiedAt.getTime() >= SENDING_MS;
}

/** A released decision whose author has not been told: the next release mails them. */
export function isUntold(abstract: {
  decision: { released: boolean; notifyState: string; notifiedAt: Date | null } | null;
  status: string;
  own: boolean;
}): boolean {
  const { decision } = abstract;
  return (
    !!decision?.released && notTold(decision) && abstract.status !== "withdrawn" && !abstract.own
  );
}

/** What a release did, from its counts: each thing that went otherwise than planned is its own sentence. */
export function releaseMessage(
  r: {
    released: number;
    told: number;
    unreleased: number;
    failed: number;
    changed: number;
    held: number;
    firstError?: string;
  },
  emailOn: boolean,
): string {
  const were = (n: number) => (n === 1 ? "was" : "were");
  return [
    `Released ${r.released}.`,
    emailOn ? `Emailed ${r.told}.` : "Email is switched off, so nobody is emailed.",
    r.unreleased ? `${r.unreleased} could not be released.` : "",
    r.failed ? `${r.failed} could not be emailed.` : "",
    r.changed ? `${r.changed} changed during the release and ${were(r.changed)} left as is.` : "",
    r.held ? `${r.held} of your own ${were(r.held)} left for another chair or an admin.` : "",
    r.firstError ? `First error: ${r.firstError}` : "",
  ]
    .filter(Boolean)
    .join(" ");
}
