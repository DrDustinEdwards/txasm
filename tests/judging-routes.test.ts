import { test } from "node:test";
import assert from "node:assert/strict";
import { EDITION, asRouteContext, db, request, setUpRouteHarness } from "./route-harness";

setUpRouteHarness();

test("the results spreadsheet says a chair's own entries are left out and flags a conflicted judge", async () => {
  await db.batch(
    [
      `INSERT INTO role_grant (id, user_id, role, edition_id, status, created_at) SELECT 'g-chair', id, 'chair', '${EDITION}', 'active', 1 FROM user WHERE email = 'reader@example.com'`,
      "UPDATE abstract SET level = 'graduate', format = 'oral', in_competition = 1 WHERE id = 'a-f'",
      `INSERT INTO abstract (id, edition_id, submitter_id, title, level, format, status, in_competition, mentor_email, created_at, updated_at) SELECT 'a-2', '${EDITION}', id, 'Second talk', 'graduate', 'oral', 'accepted', 1, 'admin@example.com', 1, 1 FROM user WHERE email = 'admin@example.com'`,
      `INSERT INTO judge_assignment (id, edition_id, abstract_id, judge_id, submitted_at, created_at, updated_at) SELECT 'ja-' || a.id, '${EDITION}', a.id, u.id, 1, 1, 1 FROM abstract a, user u WHERE u.email = 'admin@example.com'`,
      `INSERT INTO judging_item (id, edition_id, rubric, section, label, created_at) VALUES ('ji', '${EDITION}', 'oral', 'talk', 'Sample item', 1)`,
      "INSERT INTO judging_score (assignment_id, item_id, score) VALUES ('ja-a-f', 'ji', 6), ('ja-a-2', 'ji', 4)",
    ].map((sql) => db.prepare(sql)),
  );
  const { loader } = await import("../app/routes/admin.editions.$editionId.judging.results.export");
  const csv = async (who: string) =>
    (
      await loader({
        request: request(`/admin/editions/${EDITION}/judging/results/export`, who),
        params: { editionId: EDITION },
        context: asRouteContext(),
      } as never)
    ).text();
  const chairs = await csv("reader");
  assert.match(chairs, /1 presentation of yours or your students is not shown/);
  assert.doesNotMatch(chairs, /cmd\|calc/);
  assert.match(chairs, /Graduate[^\n]*,2,[^\n]*Second talk[^\n]*admin: 4 \(Conflict: Author\)/);
  const admins = await csv("admin");
  assert.match(admins, /cmd\|calc/);
  assert.doesNotMatch(admins, /not shown/);
});
