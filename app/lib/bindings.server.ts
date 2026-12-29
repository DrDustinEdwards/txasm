// cloudflare.config.ts names its Durable Objects by Worker name, which cf types as bare namespaces. These give them
// their classes, in one place.
import type { CronLock } from "@dustinedwards/site-runtime/cron-lock/durable-object";
import type { RateLimiter } from "@dustinedwards/site-runtime/rate-limit/durable-object";

export const rateLimiterOf = (env: Pick<Env, "RATE_LIMITER">) =>
  env.RATE_LIMITER as unknown as DurableObjectNamespace<RateLimiter>;

export const cronLockOf = (env: Pick<Env, "CRON_LOCK">) =>
  env.CRON_LOCK as unknown as DurableObjectNamespace<CronLock>;
