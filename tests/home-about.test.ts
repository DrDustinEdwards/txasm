import { test } from "node:test";
import assert from "node:assert/strict";
import { asRouteContext, db, request, setUpRouteHarness } from "./route-harness";

setUpRouteHarness();

// The route writes its picture credits as JSX outside a component, which this runner compiles to React.createElement.
Object.assign(globalThis, { React: await import("react") });

async function about(): Promise<string | null> {
  const { loader } = await import("../app/routes/home");
  const data = await loader({
    request: request("/"),
    params: {},
    context: asRouteContext(),
  } as never);
  return (data as { about: string | null }).about;
}

test("the home page's About text is the stored page's body, once it is no longer the seeded welcome", async () => {
  assert.equal(await about(), null, "the seeded welcome was never shown");
  await db.prepare("UPDATE page SET html = '<p>About the branch.</p>' WHERE slug = 'home'").run();
  assert.match((await about()) ?? "", /<p>About the branch\.<\/p>/);
});
