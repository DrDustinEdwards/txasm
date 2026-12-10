// A counter that stands in for the RateLimiter Durable Object: it lets the first `rules[0].limit` hits on a key through
// and refuses the rest. `used` is what each key has been asked.
export function countingLimiter() {
  const used = new Map<string, number>();
  const limiter = {
    idFromName: (name: string) => name,
    get: (id: string) => ({
      hit: async (rules: Array<{ limit: number }>) => {
        used.set(id, (used.get(id) ?? 0) + 1);
        return {
          ok: (used.get(id) ?? 0) <= rules[0].limit,
          used: 0,
          limit: rules[0].limit,
          retryAfterSeconds: 60,
          window: 60,
        };
      },
    }),
  };
  return { used, limiter: limiter as unknown as Env["RATE_LIMITER"] };
}
