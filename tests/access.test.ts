import { test } from "node:test";
import assert from "node:assert/strict";
import { accessSignIn, adminAccessOk } from "../app/lib/access.server";

// Platform admin pages open only through Cloudflare Access. Unconfigured, nobody
// passes, and the dev bypass never works off localhost. Access vouches for any address on the admin roster: the
// signed-in account is checked against the same roster by requireAdmin.
test("the admin Access check fails closed", async () => {
  const env = { ACCESS_DEV_BYPASS: "1", ADMIN_EMAIL: "admin@example.com" } as Env;
  const live = new Request("https://txasm.example.com/admin");
  assert.equal(await adminAccessOk(env, live), false);
  assert.equal(await adminAccessOk(env, new Request("http://localhost/admin")), true);
  assert.equal(await adminAccessOk({} as Env, new Request("http://localhost/admin")), false);
});

// A link followed inside the app asks for /admin.data in the background, where Access cannot sign anyone in: the
// redirect has to load the Access path as a page and come back to the page itself.
test("the way to Access is a page load that returns to the page, not to its data address", () => {
  const response = accessSignIn(
    new Request("https://txasm.example.com/admin/mail.data?_routes=a&q=1"),
  );
  assert.equal(response.status, 302);
  assert.equal(response.headers.get("X-Remix-Reload-Document"), "true");
  assert.equal(
    response.headers.get("Location"),
    `/admin/access?next=${encodeURIComponent("/admin/mail?q=1")}`,
  );
});

// Registration and its payment return, and judging, are private like the other signed-in pages.
test("registration, its payment return and judging are private paths", async () => {
  const { isPrivatePath, ROBOTS_DISALLOW } = await import("../app/lib/site-meta");
  for (const path of [
    "/judging",
    "/judging/abc",
    "/meetings/spring-2027/register",
    "/meetings/spring-2027/register/payment",
    "/admin/x",
  ]) {
    assert.equal(isPrivatePath(path), true, path);
  }
  for (const path of [
    "/meetings",
    "/meetings/spring-2027",
    "/meetings/spring-2027/abstracts",
    "/meetings/register",
    "/registered",
  ]) {
    assert.equal(isPrivatePath(path), false, path);
  }
  assert.ok(ROBOTS_DISALLOW.includes("/judging"));
  assert.ok(ROBOTS_DISALLOW.includes("/meetings/*/register"));
});

test("the old /abstracts/ address can be crawled to its redirect, and an abstract's page stays noindex", async () => {
  const { isPrivatePath, CRAWLER_DISALLOW } = await import("../app/lib/site-meta");
  assert.ok(!CRAWLER_DISALLOW.includes("/abstracts/"));
  assert.ok(CRAWLER_DISALLOW.includes("/judging"));
  assert.equal(isPrivatePath("/abstracts/abc"), true);
});
