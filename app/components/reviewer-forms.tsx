import { IntentForm } from "./intent-form";
import { Stack } from "capsomer/react/stack";
import { Text } from "capsomer/react/text";
import { Link } from "capsomer/react/link";
import { Pill } from "capsomer/react/status";
import { NativeSelect, type SelectOption } from "capsomer/react/select-native";
import { ConfirmForm } from "./confirm-form";

export type Reviewer = { userId: string; name: string | null; email: string };
type Assignment = {
  assignmentId: string;
  reviewerId: string;
  reviewerName: string | null;
  reviewerEmail: string;
  reviewSubmitted: boolean;
};

const reviewerLabel = (r: Reviewer) => (r.name ? `${r.name} (${r.email})` : r.email);

/** An assignment's state, said the same way to the chair and to the reviewer. */
export const reviewState = (submitted: boolean) => (submitted ? "Review sent" : "Review due");

/** The one reviewer picker, a "choose one" select, for a row's Add reviewer and the bulk bar alike. */
function reviewerChoice(reviewers: Reviewer[], label: string) {
  const options: SelectOption[] = reviewers.map((r) => ({
    value: r.userId,
    label: reviewerLabel(r),
  }));
  return { name: "reviewerId", label, placeholder: "Choose a reviewer", options };
}

/** One abstract's reviewers on the Assign reviewers page: who is on it, remove, and add another. A reviewer whose
 * review is in stays: the data layer refuses to take a submitted review away. */
export function ReviewerForms({
  editionId,
  abstract,
  assigned,
  reviewers,
}: {
  editionId: string;
  abstract: { id: string; reviewCount: number };
  assigned: Assignment[];
  reviewers: Reviewer[];
}) {
  const assignedIds = new Set(assigned.map((a) => a.reviewerId));
  const available = reviewers.filter((r) => !assignedIds.has(r.userId));
  const choice = reviewerChoice(available, "Add a reviewer");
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
                    {reviewState(a.reviewSubmitted)}
                  </Pill>
                </span>
                {a.reviewSubmitted ? null : (
                  <ConfirmForm
                    intent="unassign"
                    fields={{ abstractId: abstract.id, assignmentId: a.assignmentId }}
                    label={`Remove ${a.reviewerName || a.reviewerEmail}`}
                    confirm={{
                      title: `Remove ${a.reviewerName || a.reviewerEmail} from this abstract?`,
                      body: [
                        "They are no longer asked to review it, and the assignment is deleted. No review has been submitted.",
                      ],
                      action: "Remove Reviewer",
                    }}
                  >
                    Remove
                  </ConfirmForm>
                )}
              </div>
            </li>
          ))}
        </ul>
      ) : null}
      {available.length > 0 ? (
        <IntentForm
          intent="assign"
          fields={{ abstractId: abstract.id }}
          submit="Add Reviewer"
          size="sm"
          inline
        >
          <NativeSelect
            name={choice.name}
            aria-label={choice.label}
            size="sm"
            defaultValue=""
            options={[{ value: "", label: choice.placeholder, disabled: true }, ...choice.options]}
          />
        </IntentForm>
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
