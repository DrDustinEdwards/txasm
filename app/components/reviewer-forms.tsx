import { Form } from "react-router";
import { Stack } from "capsomer/react/stack";
import { Text } from "capsomer/react/text";
import { Link } from "capsomer/react/link";
import { Pill } from "capsomer/react/status";

export type Reviewer = { userId: string; name: string | null; email: string };
type Assignment = {
  assignmentId: string;
  reviewerId: string;
  reviewerName: string | null;
  reviewerEmail: string;
  reviewSubmitted: boolean;
};

export const reviewerLabel = (r: Reviewer) => (r.name ? `${r.name} (${r.email})` : r.email);

/** One abstract's reviewers on the Assign reviewers page: who is on it, remove, and add another. */
export function ReviewerForms({
  editionId,
  abstract,
  assigned,
  reviewers,
  busy,
}: {
  editionId: string;
  abstract: { id: string; reviewCount: number };
  assigned: Assignment[];
  reviewers: Reviewer[];
  busy: boolean;
}) {
  const assignedIds = new Set(assigned.map((a) => a.reviewerId));
  const available = reviewers.filter((r) => !assignedIds.has(r.userId));
  return (
    <Stack gap={3}>
      {assigned.length > 0 ? (
        <ul className="divided" aria-label="Reviewers on this abstract">
          {assigned.map((a) => (
            <li key={a.assignmentId} className="row-pad">
              <div className="cap-spread">
                <span className="cap-cluster">
                  <span>{a.reviewerName || a.reviewerEmail}</span>
                  <Pill tone={a.reviewSubmitted ? "ok" : "muted"}>
                    {a.reviewSubmitted ? "Review in" : "Review due"}
                  </Pill>
                </span>
                <Form method="post">
                  <input type="hidden" name="intent" value="unassign" />
                  <input type="hidden" name="abstractId" value={abstract.id} />
                  <input type="hidden" name="assignmentId" value={a.assignmentId} />
                  <button type="submit" className="cap-btn" data-variant="link" data-size="sm">
                    Remove
                    <span className="cap-sr-only"> {a.reviewerName || a.reviewerEmail}</span>
                  </button>
                </Form>
              </div>
            </li>
          ))}
        </ul>
      ) : null}
      {available.length > 0 ? (
        <Form method="post" className="cap-cluster">
          <input type="hidden" name="intent" value="assign" />
          <input type="hidden" name="abstractId" value={abstract.id} />
          <select
            name="reviewerId"
            defaultValue=""
            aria-label="Add a reviewer"
            className="cap-select method"
          >
            <option value="" disabled>
              Choose a reviewer
            </option>
            {available.map((r) => (
              <option key={r.userId} value={r.userId}>
                {reviewerLabel(r)}
              </option>
            ))}
          </select>
          <button type="submit" disabled={busy} className="cap-btn" data-size="sm">
            Add reviewer
          </button>
        </Form>
      ) : (
        <Text size="small" tone="muted">
          Every reviewer on this meeting is already on this abstract.
        </Text>
      )}
      <Link to={`/admin/editions/${editionId}/review/${abstract.id}`}>
        Read the reviews ({abstract.reviewCount})
      </Link>
    </Stack>
  );
}
