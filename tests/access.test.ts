import { test } from "node:test";
import assert from "node:assert/strict";
import { adminAccessOk } from "../app/lib/access.server";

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
