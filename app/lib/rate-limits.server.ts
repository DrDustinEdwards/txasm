import { rateLimiterOf } from "./bindings.server";
import { ipKey, limit } from "@dustinedwards/site-runtime/rate-limit";

// Caps on what a signed-in account (or, for the payment provider's webhook, an address) can start, on RATE_LIMITER
// like the contact form's. Generous: an organizer registering a lab group never reaches them. A counter that cannot be
// reached lets the request through, as the contact form's does.
export const RATES = {
  /** Registrations and cancelations by one account. */
  register: [{ limit: 60, windowSeconds: 60 * 60 }],
  /** Payment events and disputes marked handled by one account, apart from registrations so one cannot starve the other. */
  handled: [{ limit: 60, windowSeconds: 60 * 60 }],
  /** Online payments started by one account. */
  pay: [{ limit: 15, windowSeconds: 60 * 60 }],
  /** Abstract drafts created by one account. */
  draft: [{ limit: 20, windowSeconds: 60 * 60 }],
  /** Addresses added to a record on /account by one account: each mails a link to a stranger's inbox if mistyped. */
  address: [
    { limit: 5, windowSeconds: 60 * 60 },
    { limit: 20, windowSeconds: 24 * 60 * 60 },
  ],
  /** Printed PDFs (name badges, receipts, certificates) by one account: each is a full browser render. */
  printPdf: [{ limit: 12, windowSeconds: 10 * 60 }],
  /**
   * Document views and downloads from one address: a PDF viewer asks for a file in many ranges, so a page is a handful,
   * and a meeting's venue shares one address among everyone reading the program there.
   */
  document: [{ limit: 1200, windowSeconds: 60 }],
  /** Searches of the abstracts and the award recipients from one address: each is a full-text query on D1. */
  search: [{ limit: 60, windowSeconds: 60 }],
  /** Deliveries to the payment webhook from one address. */
  webhook: [{ limit: 300, windowSeconds: 60 }],
  /**
   * Contact messages from everyone together. A branch site gets a few a day; the per-sender limits come first and
   * count toward this only when they pass, so it is reached only by a flood from many addresses and networks.
   */
  contactDay: [{ limit: 500, windowSeconds: 24 * 60 * 60 }],
} satisfies Record<string, Array<{ limit: number; windowSeconds: number }>>;

/** Whether `key` has used up `rules` (and counts this use). */
export async function overLimit(
  env: Pick<Env, "RATE_LIMITER">,
  key: string,
  rules: Array<{ limit: number; windowSeconds: number }>,
): Promise<boolean> {
  return (
    (await limit(rateLimiterOf(env), key, rules, { onUnavailable: "allow" })).status === "limited"
  );
}

export const TOO_MANY = "That is too many tries in a short time. Wait a while, then try again.";

/**
 * A public search: past the cap for one address in a minute it answers 429 (never stored by the edge), so a script cannot
 * drive full-text queries on D1 without limit. A reader paging through results never gets near it.
 */
export async function refuseSearchFlood(env: Pick<Env, "RATE_LIMITER">, request: Request) {
  if (!(await overLimit(env, ipKey("search", request).key, RATES.search))) return;
  throw new Response(TOO_MANY, {
    status: 429,
    headers: { "Retry-After": "60", "Cache-Control": "private, no-store" },
  });
}
