import { test } from "node:test";
import assert from "node:assert/strict";
import {
  EDITION,
  asRouteContext,
  db,
  refusal,
  request,
  setUpRouteHarness,
  workerEnv,
} from "./route-harness";
import { countingLimiter } from "./rate-limiter";

// What the account and admin forms answer: a refused unknown intent, the note that says what was added, and the
// Sent Email search.
setUpRouteHarness();

// The status an action answered a post with, for the forms that refuse an intent they do not know.
async function postedStatus(
  file: string,
  path: string,
  who: string,
  fields: Record<string, string>,
): Promise<number | undefined> {
  const { action } = await import(file);
  const result = (await action({
    request: request(path, who, { method: "POST", body: new URLSearchParams(fields) }),
    params: {},
    context: asRouteContext(),
  } as never)) as { init: { status: number } | null };
  return result.init?.status;
}

test("Sent Email searches every logged mail, pages it, and says no match rather than none sent", async () => {
  const { loader } = await import("../app/routes/admin.editions.$editionId.emails");
  const insert = db.prepare(
    "INSERT INTO sent_email (id, edition_id, kind, to_email, subject, outcome, created_at) VALUES (?, ?, 'presenter_reminder', ?, 'Reminder', 'sent', ?)",
  );
  await db.batch(
    Array.from({ length: 230 }, (_, i) =>
      insert.bind(`se-${i}`, EDITION, `person${i}@example.com`, 1_000 + i),
    ),
  );
  const load = (query: string) =>
    loader({
      request: request(`/admin/editions/${EDITION}/emails${query}`, "admin"),
      params: { editionId: EDITION },
      context: asRouteContext(),
    } as never);
  const everything = (await load("")).list;
  assert.equal(everything.total, 230);
  assert.equal(everything.counts.kind.all, 230);
  assert.equal(everything.rows.length, 50);
  // The earliest mail, older than the latest 200, is still found.
  const earliest = (await load("?q=person0@example.com")).list;
  assert.deepEqual(
    earliest.rows.map((row) => row.toEmail),
    ["person0@example.com"],
  );
  // The search runs over every row in SQL: part of an address finds each mail that holds it, and the filter counts
  // stay whole.
  const part = (await load("?q=person22")).list;
  assert.equal(part.total, 11);
  assert.equal(part.counts.kind.all, 230);
  // A LIKE wildcard typed in the box is a letter, not a pattern.
  assert.equal((await load("?q=person_")).list.total, 0);
  const none = (await load("?q=nobody")).list;
  assert.equal(none.rows.length, 0);
  assert.equal(none.all, 230);
});

test("My Registrations answers an unknown intent with 400", async () => {
  assert.equal(
    await postedStatus("../app/routes/my.registrations", "/my/registrations", "reader", {
      intent: "drop",
    }),
    400,
  );
});

test("the account page answers an unknown intent with 400 and signs no device out", async () => {
  assert.equal(
    await postedStatus("../app/routes/account", "/account", "reader", {
      intent: "rename-everything",
      session: "",
    }),
    400,
  );
});

test("My Abstracts says an abstract was withdrawn after the edit page withdraws it", async () => {
  const { justDid } = await import("../app/routes/my.abstracts");
  const mine = [{ id: "a1" }];
  assert.equal(justDid(new URLSearchParams("withdrawn=a1"), mine), "Your abstract was withdrawn.");
  assert.equal(justDid(new URLSearchParams("withdrawn=someone-else"), mine), null);
});

test("the abstract edit page saves for a chair, and an accepted abstract of one's own, without submitting it", async () => {
  const { action } = await import("../app/routes/abstracts.$abstractId.edit");
  const post = async (title: string, more: Record<string, string> = {}) =>
    (await action({
      request: request("/abstracts/a-f/edit", "admin", {
        method: "POST",
        body: new URLSearchParams({ intent: "submit", title, ...more }),
      }),
      params: { abstractId: "a-f" },
      context: asRouteContext(),
    } as never)) as Response;
  const saved = () =>
    db
      .prepare("SELECT title, status, submitter_id FROM abstract WHERE id = 'a-f'")
      .first<{ title: string; status: string; submitter_id: string }>();
  const was = (await saved())!;
  const review = `/admin/editions/${EDITION}/review/a-f`;
  assert.equal((await post("Chair fix")).headers.get("location"), `${review}?done=saved`);
  assert.deepEqual(await saved(), { ...was, title: "Chair fix" });

  const setOwner = (id: string) =>
    db.prepare("UPDATE abstract SET submitter_id = ? WHERE id = 'a-f'").bind(id).run();
  const admin = await db
    .prepare("SELECT id FROM user WHERE email = 'admin@example.com'")
    .first<{ id: string }>();
  await setOwner(admin!.id);
  assert.equal((await post("Own fix")).headers.get("location"), "/my/abstracts?saved=a-f");
  assert.equal((await saved())?.title, "Own fix");
  await setOwner(was.submitter_id);
  assert.equal(
    (await post("", { intent: "withdraw" })).headers.get("location"),
    `${review}?done=withdrawn`,
  );
  assert.equal((await saved())?.status, "withdrawn");
});

test("an award page says a recipient was added, and removes its own award", async () => {
  await db
    .prepare(
      "INSERT INTO award (id, slug, name, created_at, updated_at) VALUES ('aw-route', 'route-award', 'Route Award', 1, 1)",
    )
    .run();
  const { action } = await import("../app/routes/admin.awards.$slug");
  const post = (fields: Record<string, string>) =>
    action({
      request: request("/admin/awards/route-award", "admin", {
        method: "POST",
        body: new URLSearchParams(fields),
      }),
      params: { slug: "route-award" },
      context: asRouteContext(),
    } as never);
  const recipientPage = await import("../app/routes/admin.awards.$slug.recipients.$recipientId");
  const added = (await recipientPage.action({
    request: request("/admin/awards/route-award/recipients/new", "admin", {
      method: "POST",
      body: new URLSearchParams({ intent: "create", personName: "Ada Author", year: "2027" }),
    }),
    params: { slug: "route-award", recipientId: "new" },
    context: asRouteContext(),
  } as never)) as Response;
  assert.equal(added.headers.get("location"), "/admin/awards/route-award");
  assert.ok(
    await db.prepare("SELECT id FROM award_recipient WHERE award_id = 'aw-route'").first(),
    "the recipient is saved",
  );
  const removed = (await post({ intent: "remove" })) as Response;
  assert.equal(removed.headers.get("location"), "/admin/awards");
  assert.equal(await db.prepare("SELECT id FROM award WHERE id = 'aw-route'").first(), null);
});

test("the documents and awards pages answer an unknown intent with 400", async () => {
  for (const [file, path] of [
    ["../app/routes/admin.documents", "/admin/documents"],
    ["../app/routes/admin.awards", "/admin/awards"],
  ] as const) {
    assert.equal(await postedStatus(file, path, "admin", { intent: "x" }), 400, path);
  }
});

test("the add forms on Fees, Abstract Categories and Roles say what they added, and a stale speaker role is refused", async () => {
  const post = async (file: string, path: string, fields: Record<string, string>) => {
    const { action } = await import(file);
    return action({
      request: request(path, "admin", { method: "POST", body: new URLSearchParams(fields) }),
      params: { editionId: EDITION },
      context: asRouteContext(),
    } as never);
  };
  const base = `/admin/editions/${EDITION}`;
  const feePage = await import("../app/routes/admin.editions.$editionId.categories.$categoryId");
  const feeAdded = (await feePage.action({
    request: request(`${base}/categories/new`, "admin", {
      method: "POST",
      body: new URLSearchParams({
        intent: "create",
        kind: "attendance",
        label: "Student",
        fee: "30",
      }),
    }),
    params: { editionId: EDITION, categoryId: "new" },
    context: asRouteContext(),
  } as never)) as Response;
  assert.equal(feeAdded.headers.get("location"), `${base}/categories`);
  assert.deepEqual(
    await post(
      "../app/routes/admin.editions.$editionId.abstract-categories",
      `${base}/abstract-categories`,
      { intent: "create", name: "Virology" },
    ),
    { ok: "Category added." },
  );
  assert.deepEqual(
    await post("../app/routes/admin.editions.$editionId.roles", `${base}/roles`, {
      intent: "grant",
      email: "reader@example.com",
      role: "judge",
    }),
    { ok: "Judge (Student Awards) added." },
  );
  // A role that is not one of the grantable ones is refused by the data layer on either intent, never ignored.
  for (const intent of ["grant", "revoke"]) {
    assert.deepEqual(
      await post("../app/routes/admin.editions.$editionId.roles", `${base}/roles`, {
        intent,
        email: "reader@example.com",
        userId: "u-reader",
        role: "admin",
      }),
      { error: "Role must be chair, reviewer, or judge." },
      intent,
    );
  }
  assert.deepEqual(
    await post("../app/routes/admin.editions.$editionId.speakers", `${base}/speakers`, {
      intent: "create",
      name: "Dr. Rivera",
      role: "emperor",
    }),
    { error: "Choose a role from the list." },
  );
});

test("the check-in scanner names a refused camera, a missing one and any other fault apart", async () => {
  const { cameraProblem } = await import("../app/components/code-scanner");
  const named = (name: string) => Object.assign(new Error("x"), { name });
  assert.match(cameraProblem(named("NotAllowedError")), /Allow camera access/);
  assert.match(cameraProblem(named("NotFoundError")), /No camera was found/);
  assert.match(cameraProblem(named("AbortError")), /did not start/);
});

test("Messages answers an unknown intent with 400, and an unknown person is a 404", async () => {
  assert.equal(
    await postedStatus("../app/routes/admin.messages", "/admin/messages", "admin", { id: "m-1" }),
    400,
  );

  const person = await import("../app/routes/admin.people.$id");
  const missing = await refusal(() =>
    person.loader({
      request: request("/admin/people/nobody", "admin"),
      params: { id: "nobody" },
      context: asRouteContext(),
    } as never),
  );
  assert.equal(missing?.status, 404);
});

test("the public searches answer 429, stored by no one, past a minute's searches from one address", async () => {
  const { used, limiter } = countingLimiter();
  workerEnv.RATE_LIMITER = limiter;
  try {
    for (const [file, path] of [
      ["../app/routes/abstracts", "/abstracts?q=phage"],
      ["../app/routes/awardees", "/awardees?q=smith"],
    ] as const) {
      const route = await import(file);
      used.clear();
      const ask = () =>
        refusal(() =>
          route.loader({ request: request(path), params: {}, context: asRouteContext() } as never),
        );
      for (let i = 0; i < 60; i += 1) assert.equal(await ask(), undefined);
      const refused = await ask();
      assert.equal(refused?.status, 429);
      assert.equal(refused?.headers.get("cache-control"), "private, no-store");
      // The page with no search in it is never counted.
      const plain = refusal(() =>
        route.loader({
          request: request(path.split("?")[0]),
          params: {},
          context: asRouteContext(),
        } as never),
      );
      assert.equal(await plain, undefined);
      // The route stores nothing it refused.
      assert.equal(
        route.headers({ errorHeaders: new Headers() } as never).get("cache-control"),
        null,
      );
    }
  } finally {
    delete workerEnv.RATE_LIMITER;
  }
});

test("the address-confirm link sends a signed-out person to sign in and back to the same link", async () => {
  const route = await import("../app/routes/account.address");
  const sent = await refusal(() =>
    route.loader({
      request: request("/account/address?token=abc123"),
      params: {},
      context: asRouteContext(),
    } as never),
  );
  assert.equal(sent?.status, 302);
  const to = new URL(sent?.headers.get("location") ?? "", "http://localhost");
  assert.equal(to.searchParams.get("next"), "/account/address?token=abc123");
});

test("a full add-on is marked Full and cannot be chosen", async () => {
  // tsx compiles the component's JSX to React.createElement, which the Vite build does not need.
  const React = await import("react");
  Object.assign(globalThis, { React });
  const { createElement } = React;
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { AddonList } = await import("../app/components/addon-list");
  const fee = { id: "a1", label: "Lodging", priceCents: 9900, currency: "usd" };
  const list = (full: boolean) =>
    renderToStaticMarkup(
      createElement(AddonList, {
        addons: [{ ...fee, full }],
        quantities: undefined,
        error: () => undefined,
      }),
    );
  assert.match(list(true), />Full</);
  assert.match(list(true), /No places are left/);
  assert.match(list(true), /<input[^>]*disabled/);
  assert.match(list(false), /\$99\.00 each/);
  assert.doesNotMatch(list(false), /disabled/);
});

test("My Record shows released certificates to someone with no linked record", async () => {
  const React = await import("react");
  Object.assign(globalThis, { React });
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { MemoryRouter } = await import("react-router");
  const { default: MyRecord } = await import("../app/routes/my.record");
  const certificate = {
    key: "k1",
    kind: "presentation" as const,
    editionId: "ed-1",
    editionName: "Sample meeting",
    detail: "A talk",
  };
  const page = renderToStaticMarkup(
    React.createElement(
      MemoryRouter,
      null,
      React.createElement(MyRecord, {
        loaderData: { record: null, certificates: [certificate] },
      } as never),
    ),
  );
  // The empty message is not for someone who has something listed.
  assert.doesNotMatch(page, /Your record appears when/);
  assert.match(page, /href="\/certificates\/ed-1\/presentation\?key=k1"/);
});

test("Match Authors shows its result under its own heading, not the officers'", async () => {
  const React = await import("react");
  Object.assign(globalThis, { React });
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { createRoutesStub } = await import("react-router");
  const route = await import("../app/routes/admin.people");
  const path = "/admin/people";
  const context = asRouteContext();
  const post = request(path, "admin", {
    method: "POST",
    body: new URLSearchParams({ intent: "matchAuthors" }),
  });
  const actionData = await route.action({ request: post, params: {}, context } as never);
  const loaderData = await route.loader({
    request: request(path, "admin"),
    params: {},
    context,
  } as never);
  const Stub = createRoutesStub([
    {
      id: "people",
      path,
      Component: () => React.createElement(route.default as never, { loaderData } as never),
    },
  ]);
  const page = renderToStaticMarkup(
    React.createElement(Stub, {
      initialEntries: [path],
      hydrationData: { actionData: { people: actionData } },
    }),
  );
  const [officers, authors] = page.split('id="authors-heading"');
  assert.doesNotMatch(officers, /people created/);
  assert.match(authors, /0 people created/);
});

test("Registration names the meeting's chairs with mailto links, and has no block without one", async () => {
  const React = await import("react");
  Object.assign(globalThis, { React });
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { createRoutesStub } = await import("react-router");
  const route = await import("../app/routes/registration-archive");
  const { getDataAccess } = await import("../app/lib/data-access");
  const { registrationInfo } = await import("../app/lib/registration-info.server");
  const env = workerEnv as unknown as Env;
  const da = getDataAccess(env);
  const render = async () => {
    const loaderData = await registrationInfo(da, env, await da.editions.get("csv-2027"), null);
    const Stub = createRoutesStub([
      {
        path: "/",
        Component: () => React.createElement(route.default as never, { loaderData } as never),
      },
    ]);
    return renderToStaticMarkup(React.createElement(Stub));
  };
  assert.doesNotMatch(await render(), /Organizers|mailto:/);
  await db.batch([
    db.prepare(
      "INSERT INTO user (id, email, name, created_at, updated_at) VALUES ('u-zed', 'zed@example.com', 'Zed Quill', 1, 1), ('u-abe', 'abe@example.com', 'Abe Quill', 1, 1)",
    ),
    db.prepare(
      `INSERT INTO role_grant (id, user_id, role, edition_id, created_at) VALUES ('g-zed', 'u-zed', 'chair', '${EDITION}', 1), ('g-abe', 'u-abe', 'chair', '${EDITION}', 1)`,
    ),
  ]);
  assert.match(
    await render(),
    /Organizers.*Abe Quill <a href="mailto:abe@example\.com">abe@example\.com<\/a>.*Zed Quill <a href="mailto:zed@example\.com">/,
  );
});

test("a sponsor level is made on the fees form, gives Sponsorship its register link only once it exists, registers as a registration type, and is kept off the Registration fees", async () => {
  const React = await import("react");
  Object.assign(globalThis, { React });
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { createRoutesStub } = await import("react-router");
  const route = await import("../app/routes/sponsorship");
  const { getDataAccess } = await import("../app/lib/data-access");
  const { parseFee } = await import("../app/lib/registration-form.server");
  const { registrationInfo, sponsorRegisterHref } =
    await import("../app/lib/registration-info.server");
  const env = workerEnv as unknown as Env;
  const da = getDataAccess(env);
  const admin = { userId: "admin", grants: [{ role: "admin", editionId: null }] } as never;
  assert.equal(await sponsorRegisterHref(da), null);

  const form = new FormData();
  for (const [name, value] of Object.entries({ kind: "sponsor", label: "Gold", fee: "500" }))
    form.set(name, value);
  form.set("active", "on");
  const gold = await da.registrationCategories.create(admin, EDITION, parseFee(form));
  assert.deepEqual([gold.kind, gold.sponsor], ["attendance", true]);

  const info = await registrationInfo(da, env, await da.editions.get("csv-2027"), null);
  assert.deepEqual(
    info.meeting.fees.map((fee) => fee.label),
    ["Student"],
  );
  assert.deepEqual(
    info.meeting.offers.map((offer) => offer.name),
    ["Student"],
  );

  const registerHref = await sponsorRegisterHref(da);
  const loaderData = { html: "<p>Benefits</p>", renderVersion: 0, action: null, registerHref };
  const Stub = createRoutesStub([
    {
      path: "/",
      Component: () => React.createElement(route.default as never, { loaderData } as never),
    },
  ]);
  assert.match(
    renderToStaticMarkup(React.createElement(Stub)),
    /href="\/meetings\/csv-2027\/register".*Register as a Sponsor.*Benefits/,
  );

  const reader = (await db
    .prepare("SELECT id FROM user WHERE email = 'reader@example.com'")
    .first<{ id: string }>())!;
  const made = await da.registrations.register(
    { userId: reader.id, grants: [] } as never,
    EDITION,
    {
      categoryId: gold.id,
      firstName: "Zed",
      lastName: "Quillfeather",
      email: "sponsor@example.com",
      photoOk: true,
    },
  );
  assert.equal(made.totalCents, 50000);
  await assert.rejects(
    db.prepare("UPDATE registration_category SET sponsor = 2 WHERE id = ?").bind(gold.id).run(),
    /sponsor is one of 0, 1/,
  );
});
