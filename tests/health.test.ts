import { test } from "node:test";
import assert from "node:assert/strict";
import { asRouteContext, db, setUpRouteHarness } from "./route-harness";

setUpRouteHarness();

test("/health warns while a purge of the stored pages has failed, until one goes through", async () => {
  const { recordPurge } = await import("@dustinedwards/site-runtime/edge-cache");
  const { outcomeStore } = await import("../app/lib/outcome-store");
  const { loader } = await import("../app/routes/health");
  const purge = async () => {
    const response = (await loader({ context: asRouteContext() } as never)) as Response;
    const { checks } = (await response.json()) as {
      checks: Array<{ name: string; status: string }>;
    };
    return checks.find((check) => check.name === "cache-purge")?.status;
  };
  assert.equal(await purge(), "pass");
  await recordPurge(outcomeStore(db), "admin POST", false);
  assert.equal(await purge(), "warn");
  await recordPurge(outcomeStore(db), "admin POST", true);
  assert.equal(await purge(), "pass");
});
