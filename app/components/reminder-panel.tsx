import { ConfirmButton } from "~/components/confirm-button";
import { Field } from "capsomer/react/field";
import { Form, useNavigation } from "react-router";
import { Disclosure } from "capsomer/react/disclosure";
import "capsomer/disclosure.css";
import { Stack } from "capsomer/react/stack";
import { Text } from "capsomer/react/text";
import { formatDate } from "capsomer/behavior/time";
import { DATE_TIME } from "~/lib/format";
import type { SentEmailOutcome } from "~/db/outreach-schema";

// "Remind" for the people who have not finished: who, how much is left, when the chair last sent it, and the one button.
// The route's action runs outreach.server.ts remindOpenWork on intent "remind".
export function ReminderPanel({
  noun,
  people,
  lastRun,
}: {
  /** "reviewers" or "judges". */
  noun: "reviewers" | "judges";
  people: { userId: string; name: string | null; email: string; open: number }[];
  lastRun: { at: Date | string; outcome: SentEmailOutcome } | null;
}) {
  const busy = useNavigation().state === "submitting";
  const open = people.reduce((sum, person) => sum + person.open, 0);
  const work = noun === "judges" ? "score sheets" : "reviews";
  return (
    <Disclosure
      summary={`Remind ${noun.replace(/^./, (c) => c.toUpperCase())}${people.length > 0 ? ` (${people.length} With Work Open)` : ""}`}
      size="sm"
      marker="triangle"
    >
      <Stack gap={3}>
        <Text as="p" size="small" tone="muted" role="status">
          {people.length === 0
            ? `No ${noun} have ${work} still open.`
            : `${people.length} ${people.length === 1 ? noun.slice(0, -1) : noun} with ${open} ${work} still open.`}{" "}
          {lastRun
            ? `Last sent ${formatDate(new Date(lastRun.at), DATE_TIME)}${
                {
                  sent: "",
                  sending: ", and it was not confirmed",
                  failed: ", and it failed",
                  not_configured: ", not delivered because email is switched off",
                }[lastRun.outcome]
              }.`
            : "Not sent yet."}
        </Text>
        {people.length > 0 ? (
          <>
            <ul
              className="plain-lines"
              aria-label={`${noun.charAt(0).toUpperCase()}${noun.slice(1)} With Work Open`}
            >
              {people.map((person) => (
                <li key={person.userId}>
                  <Text as="span" size="small">
                    {person.name || person.email}, {person.open} open
                  </Text>
                </li>
              ))}
            </ul>
            <Form method="post">
              <Stack gap={3}>
                <input type="hidden" name="intent" value="remind" />
                <Field label="Note Added Above the List (Optional)">
                  <textarea
                    id="remind-note"
                    name="note"
                    rows={3}
                    maxLength={1000}
                    className="cap-input"
                  />
                </Field>
                <div>
                  <ConfirmButton
                    disabled={busy}
                    className="cap-btn"
                    data-variant="primary"
                    data-size="sm"
                    confirm={{
                      title: `Email ${people.length} ${people.length === 1 ? noun.slice(0, -1) : noun}?`,
                      body: [
                        `Each person gets one email listing the ${work} they still have open. Sent email cannot be recalled.`,
                      ],
                      action: `Send ${people.length === 1 ? "Email" : `${people.length} Emails`}`,
                    }}
                  >
                    Email {people.length}{" "}
                    {people.length === 1
                      ? noun.slice(0, -1).replace(/^./, (c) => c.toUpperCase())
                      : noun.replace(/^./, (c) => c.toUpperCase())}
                  </ConfirmButton>
                </div>
              </Stack>
            </Form>
          </>
        ) : null}
      </Stack>
    </Disclosure>
  );
}
