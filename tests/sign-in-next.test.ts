import { test } from "node:test";
import assert from "node:assert/strict";
import { isReauthPath, memberNext } from "../app/lib/sign-in-next";

// Where signing in may send a person back to: member pages on this site, nothing else.
test("member pages are allowed, with their query", () => {
  for (const path of [
    "/submit/fall-2027",
    "/my/abstracts",
    "/review/abc",
    "/judging/abc",
    "/abstracts/abc/edit",
    "/account?x=1",
    "/chair",
    "/meetings/fall-2027/register",
    "/admin/editions/e1/review?tab=1",
  ]) {
    assert.equal(memberNext(path), path);
  }
});

test("addresses, other pages, odd spellings and Access's own path are refused", () => {
  for (const path of [
    "https://evil.example/",
    "//evil.example",
    "/\\evil.example",
    "/my/../evil",
    "/awards",
    "/meetings/fall-2027/program",
    "/admin/access",
    "/admin/access?next=/admin",
    "javascript:alert(1)",
    "",
    "/\tmy/abstracts",
  ]) {
    assert.equal(memberNext(path), null, path);
  }
  assert.equal(memberNext(undefined), null);
});

test("only /account asks for a fresh sign-in", () => {
  assert.equal(isReauthPath("/account"), true);
  assert.equal(isReauthPath("/account/email"), true);
  assert.equal(isReauthPath("/accounting"), false);
  assert.equal(isReauthPath("/my/abstracts"), false);
});
