import { test } from "node:test";
import assert from "node:assert/strict";
import { EDITION, asRouteContext, refusal, request, setUpRouteHarness } from "./route-harness";

// Every page of the admin area refuses someone who holds nothing, and every member page refuses a signed-out visitor:
// each route's own loader is called as the Worker would call it, so a route that loses its guard fails here.
setUpRouteHarness();

type Entry = { path?: string; file: string; children?: Entry[] };

async function routesUnder(prefixes: string[]) {
  const { default: routes } = await import("../app/routes");
  const found: { path: string; file: string }[] = [];
  const walk = (entries: Entry[], base: string) => {
    for (const entry of entries) {
      const path = [base, entry.path].filter(Boolean).join("/");
      if (entry.path !== undefined) found.push({ path: `/${path}`, file: entry.file });
      walk(entry.children ?? [], path);
    }
  };
  walk(routes as unknown as Entry[], "");
  return found.filter(({ path }) =>
    prefixes.some((prefix) => path === prefix || path.startsWith(`${prefix}/`)),
  );
}

/** What the route's loader answers `who`: the status of what it threw or returned, or "data". */
async function answer({ path, file }: { path: string; file: string }, who?: string) {
  const route = (await import(`../app/${file}`)) as { loader?: (args: never) => unknown };
  if (!route.loader) return "no loader";
  const params: Record<string, string> = {};
  const address = path.replace(/:([A-Za-z]+)\??|\*/g, (_all, name?: string) => {
    const value = name === "editionId" ? EDITION : "x";
    params[name ?? "*"] = value;
    return value;
  });
  const args = { request: request(address, who), params, context: asRouteContext() };
  try {
    const result = await route.loader(args as never);
    return result instanceof Response ? result.status : "data";
  } catch (error) {
    return error instanceof Response ? error.status : `threw ${String(error)}`;
  }
}

test("no page of the admin area gives data to an account that holds nothing, or to a signed-out visitor", async () => {
  const pages = await routesUnder(["/admin", "/chair"]);
  assert.ok(pages.length > 50);
  const wrong: string[] = [];
  for (const page of pages) {
    for (const who of ["reader", undefined]) {
      const status = await answer(page, who);
      if (status === "no loader") continue;
      if (![302, 403, 404].includes(status as number)) {
        wrong.push(`${page.path} as ${who ?? "nobody"}: ${status}`);
      }
    }
  }
  assert.deepEqual(wrong, []);
});

test("no member page gives data to a signed-out visitor", async () => {
  const pages = await routesUnder([
    "/my",
    "/account",
    "/review",
    "/judging",
    "/abstracts/:abstractId",
    "/submit",
    "/certificates",
    "/registrations",
  ]);
  assert.ok(pages.length > 10);
  const wrong: string[] = [];
  for (const page of pages) {
    // The page an emailed change link lands on is for whoever holds the link, signed in or not.
    if (page.path === "/account/email") continue;
    const status = await answer(page);
    // A certificate is found only by its owner, so nobody else learns that it exists.
    if (![302, 404, "no loader"].includes(status)) wrong.push(`${page.path}: ${status}`);
  }
  assert.deepEqual(wrong, []);
});

test("a registration that is not the asker's, or not this meeting's, is not found", async () => {
  const mine = await import("../app/routes/my.registrations.$registrationId.change");
  const desk =
    await import("../app/routes/admin.editions.$editionId.registrations.$registrationId");
  const change =
    await import("../app/routes/admin.editions.$editionId.registrations.$registrationId.change");
  const context = asRouteContext();
  const stranger = { registrationId: "no-such-registration" };
  const elsewhere = { editionId: EDITION, ...stranger };
  const base = `/admin/editions/${EDITION}/registrations/x`;
  const refusals = [
    () =>
      mine.loader({
        request: request("/my/registrations/x/change", "admin"),
        params: stranger,
        context,
      } as never),
    () => desk.loader({ request: request(base, "admin"), params: elsewhere, context } as never),
    () =>
      change.loader({
        request: request(`${base}/change`, "admin"),
        params: elsewhere,
        context,
      } as never),
    () =>
      change.action({
        request: request(`${base}/change`, "admin", {
          method: "POST",
          body: new URLSearchParams(),
        }),
        params: elsewhere,
        context,
      } as never),
  ];
  for (const run of refusals) assert.equal((await refusal(run))?.status, 404);
});
