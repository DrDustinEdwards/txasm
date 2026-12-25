import { useState } from "react";
import { Panel } from "capsomer/react/panel";
import { Stack } from "capsomer/react/stack";
import { Text } from "capsomer/react/text";
import { ConfirmForm } from "~/components/confirm-form";
import { plural } from "@drdustinedwards/site-helpers/text";

/** What a meeting holds, as the Test Meeting panel and its delete confirmation count it. */
export interface TestMeetingCounts {
  registrations: number;
  payments: number;
  abstracts: number;
  fees: number;
}

/**
 * The Test Meeting section of a meeting's settings page, for admins (docs/test-meeting.md). A meeting with no data may be
 * marked a test meeting; a test meeting shows its private link, can have a new one made, and can be deleted whole.
 */
export function TestMeetingPanel({
  isTest,
  link,
  counts,
}: {
  isTest: boolean;
  link: string | null;
  counts: TestMeetingCounts;
}) {
  const [copied, setCopied] = useState(false);
  const empty = counts.registrations + counts.payments + counts.abstracts === 0;
  if (!isTest) {
    return (
      <Panel title="Test Meeting" level={2}>
        {empty ? (
          <Stack>
            <Text tone="muted">
              A test meeting is hidden from the menu, search, and Google, and opens only by a
              private link you send. It counts toward no real record. This can be set only while the
              meeting has no registrations, payments, or abstracts, and it can never be turned off:
              a test meeting never becomes a real one, and a real meeting with data never becomes a
              test.
            </Text>
            <div>
              <ConfirmForm
                intent="test-mark"
                fields={{}}
                variant="default"
                confirm={{
                  title: "Make this a test meeting?",
                  body: ["This cannot be undone. A test meeting never becomes a real meeting."],
                  action: "Make This a Test Meeting",
                }}
              >
                Make This a Test Meeting
              </ConfirmForm>
            </div>
          </Stack>
        ) : (
          <Text tone="muted">
            This meeting has {plural(counts.registrations, "registration")},{" "}
            {plural(counts.payments, "payment")}, and {plural(counts.abstracts, "abstract")}, so it
            cannot be a test meeting. A real meeting with data never becomes a test.
          </Text>
        )}
      </Panel>
    );
  }
  return (
    <Panel title="Test Meeting" level={2}>
      <Stack>
        <Text tone="muted">
          This is a test meeting. Only people with its private link and the people who run it can
          open it. It can never become a real meeting.
        </Text>
        {link ? (
          <Stack gap={2}>
            <Text as="span" weight="strong">
              Private Link
            </Text>
            <Text size="small" tone="muted">
              Send this link to the people who will test. It sets a cookie on their browser and then
              opens the meeting.
            </Text>
            {/* Wraps at any character, so the whole link shows on a phone. */}
            <code id="testLink" style={{ overflowWrap: "anywhere", userSelect: "all" }}>
              {link}
            </code>
            <div>
              <button
                type="button"
                className="cap-btn"
                onClick={() => {
                  void navigator.clipboard.writeText(link).then(() => setCopied(true));
                }}
              >
                {copied ? "Copied" : "Copy"}
              </button>
            </div>
          </Stack>
        ) : null}
        <div className="cap-cluster">
          <ConfirmForm
            intent="test-renew"
            fields={{}}
            variant="default"
            confirm={{
              title: "Make a new link?",
              body: ["The old link and every browser that opened it stop working at once."],
              action: "Make a New Link",
            }}
          >
            Make a New Link
          </ConfirmForm>
          <ConfirmForm
            intent="test-delete"
            fields={{}}
            variant="danger"
            confirm={{
              title: "Delete this test meeting?",
              body: [
                `This removes the meeting and everything in it: ${plural(counts.registrations, "registration")}, ${plural(counts.payments, "payment")}, ${plural(counts.abstracts, "abstract")}, and ${plural(counts.fees, "fee")}. It cannot be undone.`,
              ],
              action: "Delete Test Meeting",
            }}
          >
            Delete Test Meeting
          </ConfirmForm>
        </div>
      </Stack>
    </Panel>
  );
}
