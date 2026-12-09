import { Form, useNavigation } from "react-router";
import { Panel } from "capsomer/react/panel";
import { Stack } from "capsomer/react/stack";
import { Text } from "capsomer/react/text";
import { formatDate } from "capsomer/behavior/time";
import { DATE_TIME } from "~/lib/format";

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
  lastRun: { at: Date | string; outcome: "sent" | "not_configured" | "failed" } | null;
}) {
  const busy = useNavigation().state === "submitting";
  const open = people.reduce((sum, person) => sum + person.open, 0);
  const work = noun === "judges" ? "score sheets" : "reviews";
  return (
    <Panel title={`Remind ${noun.replace(/^./, (c) => c.toUpperCase())}`} level={2}>
      <Stack gap={3}>
        <Text as="p" size="small" tone="muted" role="status">
          {people.length === 0
            ? `No ${noun} have ${work} still open.`
            : `${people.length} ${people.length === 1 ? noun.slice(0, -1) : noun} with ${open} ${work} still open.`}{" "}
          {lastRun
            ? `Last sent ${formatDate(new Date(lastRun.at), DATE_TIME)}${
                lastRun.outcome === "sent"
                  ? ""
                  : lastRun.outcome === "failed"
                    ? ", and it failed"
                    : ", not delivered because email is switched off"
              }.`
            : "Not sent yet."}
        </Text>
        {people.length > 0 ? (
          <>
            <ul className="plain-lines" aria-label={`${noun} with work open`}>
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
                <div className="cap-field">
                  <label htmlFor="remind-note" className="cap-field-label">
                    Note added above the list (optional)
                  </label>
                  <textarea
                    id="remind-note"
                    name="note"
                    rows={3}
                    maxLength={1000}
                    className="cap-input"
                  />
                </div>
                <div>
                  <button
                    type="submit"
                    disabled={busy}
                    className="cap-btn"
                    data-variant="primary"
                    data-size="sm"
                  >
                    Email {people.length} {people.length === 1 ? noun.slice(0, -1) : noun}
                  </button>
                </div>
              </Stack>
            </Form>
          </>
        ) : null}
      </Stack>
    </Panel>
  );
}
