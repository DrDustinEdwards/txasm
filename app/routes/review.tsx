import { Text, Title } from "capsomer/react/text";
import { DATE_TIME } from "~/lib/format";
import { Empty } from "capsomer/react/empty";
import { Pill } from "capsomer/react/status";
import { Link } from "capsomer/react/link";
import { plainTitle } from "~/lib/a11y-names";
import { StaticStatTile, StatTiles } from "capsomer/react/stat-tile";
import "capsomer/stat-tile.css";
import { RowTitle } from "~/components/member-parts";
import "~/styles/member.css";
import type { Route } from "./+types/review";
import { pageTitle } from "~/lib/site-meta";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { requireActor } from "~/lib/auth.server";
import { getDataAccess } from "~/lib/data-access";
import { formatDate } from "capsomer/behavior/time";

export const handle = { hydrate: true };

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Review"));
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const { actor } = await requireActor(request);
  const { env } = context.get(cloudflareContext);
  const assignments = await getDataAccess(env).reviews.listAssignedAll(actor);
  const now = Date.now();
  return {
    assignments: assignments
      .map((a) => ({
        ...a,
        overdue: !a.reviewSubmitted && a.dueAt !== null && a.dueAt.getTime() < now,
      }))
      // What still needs a review comes first, soonest due first; the finished ones follow.
      .sort(
        (x, y) =>
          Number(x.reviewSubmitted) - Number(y.reviewSubmitted) ||
          (x.dueAt?.getTime() ?? Infinity) - (y.dueAt?.getTime() ?? Infinity),
      ),
  };
}

export default function ReviewDashboard({ loaderData }: Route.ComponentProps) {
  const { assignments } = loaderData;
  const todo = assignments.filter((a) => !a.reviewSubmitted);
  const done = assignments.length - todo.length;

  return (
    <div className="member-page">
      <div className="member-head">
        <Title as="h1" size={2}>
          Review abstracts
        </Title>
        <p>
          The abstracts a chair assigned to you. Read each one, choose a recommendation and add a
          comment.
        </p>
      </div>

      {assignments.length === 0 ? (
        <Empty
          kind="nothing-yet"
          title="No abstracts are assigned to you. When a chair assigns some, they appear here."
        />
      ) : (
        <>
          <StatTiles label="Your reviews">
            <StaticStatTile
              label="To review"
              figure={todo.length}
              tone={todo.length > 0 ? "warn" : "ok"}
            />
            <StaticStatTile label="Sent" figure={done} />
            {todo.some((a) => a.overdue) ? (
              <StaticStatTile
                label="Overdue"
                figure={todo.filter((a) => a.overdue).length}
                tone="crit"
              />
            ) : null}
          </StatTiles>
          <ul className="member-rows">
            {assignments.map((assignment) => (
              <li key={assignment.assignmentId}>
                <div className="member-row-main">
                  <RowTitle
                    to={`/review/${assignment.assignmentId}`}
                    html={assignment.title}
                    fallback="Untitled abstract"
                  />
                  <Text size="small" tone="muted">
                    {assignment.editionName}.{" "}
                    {assignment.dueAt
                      ? `Due ${formatDate(assignment.dueAt, DATE_TIME)}.`
                      : "No due date."}
                  </Text>
                </div>
                <div className="member-row-side">
                  {assignment.reviewSubmitted ? (
                    <Pill tone="ok">Review sent</Pill>
                  ) : assignment.overdue ? (
                    <Pill tone="crit">Overdue</Pill>
                  ) : (
                    <Pill tone="warn">To review</Pill>
                  )}
                  <Link to={`/review/${assignment.assignmentId}`}>
                    {assignment.reviewSubmitted ? "View or edit" : "Review"}
                    <span className="cap-sr-only">
                      {" "}
                      {plainTitle(assignment.title, "untitled abstract")}
                    </span>
                  </Link>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
