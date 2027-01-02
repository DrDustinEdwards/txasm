import { test } from "node:test";
import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import React, { createElement } from "react";
import { createRoutesStub } from "react-router";
import {
  asRouteContext,
  db,
  EDITION,
  refusal,
  request,
  setUpRouteHarness,
  workerEnv,
} from "./route-harness";

// The program builder as the Worker calls it: a session's date and times, its talks' own times, the order, the tracks
// beside it, and whether the program PDF still says what the program does.
setUpRouteHarness();

const path = `/admin/editions/${EDITION}/program`;
const args = (req: Request, editionId = EDITION) =>
  ({ request: req, params: { editionId }, context: asRouteContext() }) as never;
const route = () => import("../app/routes/admin.editions.$editionId.program");
const load = async () => (await route()).loader(args(request(path, "admin")));
const post = async (fields: Record<string, string>) =>
  (await route()).action(
    args(request(path, "admin", { method: "POST", body: new URLSearchParams(fields) })),
  ) as Promise<{ ok?: unknown; error?: string }>;
const sessions = async () =>
  (await load()).schedule.days.flatMap((d) => d.slots.flatMap((s) => s.items));
const named = async (title: string) => (await sessions()).find((s) => s.title === title)!;
const talkOf = async (title: string) => (await named(title)).items[0]!;

const talks = { title: "Talks", sessionDate: "2027-03-13", startsTime: "09:00", endsTime: "11:00" };

test("moving a session moves its times and its talks' own times to the new day", async () => {
  await db
    .prepare(
      "UPDATE edition SET status = 'scheduled', meeting_starts_at = ?, meeting_ends_at = ? WHERE id = ?",
    )
    .bind(Date.parse("2027-03-13T14:00:00Z"), Date.parse("2027-03-14T22:00:00Z"), EDITION)
    .run();
  assert.equal((await post({ intent: "session-create", ...talks })).ok, "Session added.");
  const { id: sessionId } = await named("Talks");
  await post({ intent: "item-add-custom", sessionId, customTitle: "Opening" });
  const item = {
    intent: "item-update",
    itemId: (await talkOf("Talks")).id,
    customTitle: "Opening",
  };
  await post({ ...item, time: "09:15" });
  assert.equal((await talkOf("Talks")).startsAt?.toISOString(), "2027-03-13T15:15:00.000Z");
  // The clocks go forward that night: 9:15 stays 9:15.
  const moved = { intent: "session-update", sessionId, ...talks, sessionDate: "2027-03-14" };
  assert.equal((await post(moved)).ok, "Session saved.");
  const now = await named("Talks");
  assert.equal(now.startsAt?.toISOString(), "2027-03-14T14:00:00.000Z");
  assert.equal(now.endsAt?.toISOString(), "2027-03-14T16:00:00.000Z");
  assert.equal(now.items[0]?.startsAt?.toISOString(), "2027-03-14T14:15:00.000Z");
  assert.match((await post({ ...item, time: "02:30" })).error!, /does not exist in Central Time/);
  await post({ ...item, time: "" });
  assert.equal((await talkOf("Talks")).startsAt, null);
});

test("a session's date, start, and end are one day", async () => {
  const { getDataAccess } = await import("../app/lib/data-access");
  const da = getDataAccess(workerEnv as unknown as Env);
  const admin = { userId: "a", grants: [{ role: "admin", editionId: null }] } as never;
  const { id } = await named("Talks");
  for (const patch of [
    { sessionDate: new Date("2027-03-13") },
    { startsAt: new Date("2027-03-13T15:00:00Z") },
    { endsAt: new Date("2027-04-20T15:00:00Z") },
  ])
    await assert.rejects(da.programSessions.update(admin, id, patch), /start and end on its date/);
});

test("a track beside a session is entered once, and only beside one with times", async () => {
  const { id: sessionId } = await named("Talks");
  const track = { intent: "session-add-concurrent", sessionId, title: "Workshop" };
  assert.ok((await post(track)).ok);
  assert.match((await post(track)).error!, /already in the program/);
  await post({ intent: "session-create", title: "Lunch" });
  const untimed = { ...track, sessionId: (await named("Lunch")).id, title: "Beside Lunch" };
  assert.match((await post(untimed)).error!, /start and end first/);
});

test("only sessions the clock does not order can be moved by hand", async () => {
  await post({ intent: "session-create", title: "Social" });
  await post({
    intent: "session-create",
    ...talks,
    title: "Evening",
    startsTime: "18:00",
    endsTime: "19:00",
    sessionDate: "2027-03-14",
  });
  const untimed = async () => (await sessions()).filter((s) => !s.startsAt).map((s) => s.title);
  assert.deepEqual(await untimed(), ["Lunch", "Social"]);
  const up = { intent: "session-move", direction: "up" };
  assert.equal((await post({ ...up, sessionId: (await named("Social")).id })).ok, true);
  assert.deepEqual(await untimed(), ["Social", "Lunch"]);
  assert.match(
    (await post({ ...up, sessionId: (await named("Evening")).id })).error!,
    /listed by their time/,
  );
});

test("the program PDF is out of date after anything it prints changes or goes, and not otherwise", async () => {
  const { getDataAccess } = await import("../app/lib/data-access");
  const { generatePdf } = await import("../app/lib/generated-pdf.server");
  const { fileState } = await import("capsomer/behavior/generated-file");
  const env = workerEnv as unknown as Env;
  const da = getDataAccess(env);
  const who = (await db.prepare("SELECT id FROM user LIMIT 1").first<{ id: string }>())!.id;
  const admin = { userId: who, grants: [{ role: "admin", editionId: null }] } as never;
  const make = async (during = async () => {}) => {
    const source = await da.program.getProgramData(admin, EDITION);
    await generatePdf(env, da, admin, {
      editionId: EDITION,
      category: "program",
      stem: "program",
      html: "<p>program</p>",
      source,
      origin: "http://localhost",
      what: "the program",
      fileName: () => "Program.pdf",
      render: async () => (await during(), new Uint8Array([1])),
    });
  };
  const state = async () => fileState((await load()).document?.record).state;
  const speaker = (name: string, invitation: "invited" | "confirmed") =>
    da.invitedSpeakers.create(admin, { editionId: EDITION, name, invitation });
  assert.equal(await state(), "none");
  const guest = (await speaker("Casey Example", "confirmed"))!;
  await make();
  assert.equal(await state(), "ready");
  // Someone only invited is not printed.
  await speaker("Later Example", "invited");
  assert.equal(await state(), "ready");
  const { id: lunch } = await named("Lunch");
  const { id: item } = await talkOf("Talks");
  const changes: [string, () => Promise<unknown>][] = [
    [
      "an officer added",
      () =>
        da.branchOfficers.create(admin, {
          section: "officer",
          role: "Archivist",
          name: "Ana Quill",
        }),
    ],
    ["a speaker deleted", () => da.invitedSpeakers.remove(admin, guest.id)],
    ["an item deleted", () => post({ intent: "item-delete", itemId: item })],
    ["a session deleted", () => post({ intent: "session-delete", sessionId: lunch })],
    [
      "the venue changed",
      () =>
        db.prepare("UPDATE edition SET venue_name = 'New Hall' WHERE id = ?").bind(EDITION).run(),
    ],
  ];
  for (const [what, change] of changes) {
    await change();
    assert.equal(await state(), "stale", what);
    await make();
    assert.equal(await state(), "ready", what);
  }
  await make(async () => {
    await speaker("Meanwhile Example", "confirmed");
  });
  assert.equal(await state(), "stale", "changed while it was being made");
});

test("an address with no such award or meeting is a 404, and a form naming another meeting's session a 403", async () => {
  const at = (file: string, params: Record<string, string>) => async () =>
    (await import(`../app/routes/${file}.tsx`)).loader({
      request: request("/admin/x", "admin"),
      params,
      context: asRouteContext(),
    } as never);
  for (const [file, params] of [
    ["admin.awards.$slug", { slug: "none" }],
    ["admin.awards.$slug.recipients.$recipientId", { slug: "none", recipientId: "new" }],
    ["admin.editions.$editionId.program", { editionId: "none" }],
    ["admin.editions.$editionId.planning.budget", { editionId: "none" }],
  ] as const)
    assert.equal((await refusal(at(file, params)))?.status, 404, file);
  const { ForbiddenError } = await import("../app/lib/data-access");
  const { formError } = await import("../app/lib/form.server");
  assert.equal((await refusal(() => formError(new ForbiddenError())))?.status, 403);
});

test("the public program links its abstracts only once they are public, and names no empty navigation", async () => {
  // tsx compiles the page's JSX to React.createElement.
  (globalThis as { React?: unknown }).React = React;
  const { loader, default: Page } = await import("../app/routes/meetings.$slug.program");
  const html = async () => {
    const slug = "csv-2027";
    const loaderData = await loader({ params: { slug }, context: asRouteContext() } as never);
    const Stub = createRoutesStub([
      { path: "/", Component: () => createElement(Page as never, { loaderData } as never) },
    ]);
    return renderToStaticMarkup(createElement(Stub));
  };
  await db.prepare("DELETE FROM invited_speaker").run();
  assert.doesNotMatch(await html(), /On this page/);
  await db.batch([
    db.prepare("DELETE FROM program_session"),
    db
      .prepare(
        "INSERT INTO sponsor (id, edition_id, name, created_at, updated_at) VALUES ('sp', ?, 'Sample Sponsor', 1, 1)",
      )
      .bind(EDITION),
  ]);
  assert.doesNotMatch(await html(), /csv-2027\/abstracts/);
  await db.prepare("UPDATE edition SET abstracts_public_at = 1").run();
  assert.match(await html(), /csv-2027\/abstracts/);
});
