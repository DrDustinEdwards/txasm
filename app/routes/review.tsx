import { reviewState } from "~/components/reviewer-forms";
import { Text, Title } from "capsomer/react/text";
import { Banner } from "capsomer/react/banner";
import { deadlinePassed, formatDeadline } from "~/lib/format";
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

export const handle = { hydrate: true };

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "My Reviews"));
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const { actor } = await requireActor(request);
  const { env } = context.get(cloudflareContext);
  const assignments = await getDataAccess(env).reviews.listAssignedAll(actor);
  const now = Date.now();
  return {
    sent: new URL(request.url).searchParams.has("sent"),
    assignments: assignments
      .map((a) => ({
        ...a,
        // An assignment with no date of its own is due when the meeting's reviews are.
        due: a.dueAt ?? a.reviewDeadline,
        overdue:
          !a.reviewSubmitted &&
          (a.dueAt ?? a.reviewDeadline) !== null &&
          deadlinePassed((a.dueAt ?? a.reviewDeadline)!, now),
      }))
      // What still needs a review comes first, soonest due first; the finished ones follow.
      .sort(
        (x, y) =>
          Number(x.reviewSubmitted) - Number(y.reviewSubmitted) ||
          (x.due?.getTime() ?? Infinity) - (y.due?.getTime() ?? Infinity),
      ),
  };
}

export default function ReviewDashboard({ loaderData }: Route.ComponentProps) {
  const { assignments, sent } = loaderData;
  const todo = assignments.filter((a) => !a.reviewSubmitted);
  const done = assignments.length - todo.length;

  return (
    <div className="member-page">
      <div className="member-head">
        <Title as="h1" size={2}>
          My Reviews
        </Title>
      </div>

      {sent ? <Banner tone="ok">Your review was sent.</Banner> : null}

      {assignments.length === 0 ? (
        <Empty kind="nothing-yet" title="No abstracts are assigned to you." />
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
                    {assignment.due ? `Due ${formatDeadline(assignment.due)}.` : "No due date."}
                  </Text>
                </div>
                <div className="member-row-side">
                  {assignment.reviewSubmitted ? (
                    <Pill tone="ok">{reviewState(true)}</Pill>
                  ) : assignment.overdue ? (
                    <Pill tone="crit">Overdue</Pill>
                  ) : (
                    <Pill tone="warn">{reviewState(false)}</Pill>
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
