import type { ReactNode } from "react";
import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { routerRenderLink } from "capsomer/react/link";
import { Stack } from "capsomer/react/stack";
import { TabLink, TabsNav } from "capsomer/react/tabs";
import { Text, Title } from "capsomer/react/text";
import "capsomer/tabs.css";
import "~/styles/planning.css";
import { AdminForm } from "~/components/admin-form";
import { AdminPage } from "~/components/admin-page";
import { ConfirmForm } from "~/components/confirm-form";
import { EditToggle } from "~/components/row-edit";
import type { FieldError } from "~/lib/field-errors";
import { centralDay, joinMeta, meetingDay } from "~/lib/format";
import { dateRange } from "~/lib/meeting-display";
import { daysBetween } from "~/lib/planning";
import { plural } from "@drdustinedwards/site-helpers/text";

const TABS = [
  { id: "tasks", label: "Tasks", path: "" },
  { id: "budget", label: "Budget", path: "/budget" },
  { id: "venue", label: "Venue and Food", path: "/venue" },
] as const;

/** "in 98 days", "tomorrow", "today"; nothing once the meeting has started. */
function countdown(startsAt: Date | null, now: number): string | null {
  const start = meetingDay(startsAt);
  if (!start) return null;
  const days = daysBetween(centralDay(new Date(now)), start);
  if (days < 0) return null;
  return days === 0 ? "today" : days === 1 ? "tomorrow" : `in ${plural(days, "day")}`;
}

/** The frame of the plan's three pages: one heading, when the meeting is, and the tabs between them. */
export function PlanningPage({
  edition,
  tab,
  now,
  actions,
  post,
  children,
}: {
  edition: { id: string; name: string; meetingStartsAt: Date | null; meetingEndsAt: Date | null };
  tab: (typeof TABS)[number]["id"];
  now: number;
  actions?: ReactNode;
  /** The page's action data: its message shows under the tabs. */
  post: unknown;
  children: ReactNode;
}) {
  const status = useActionStatus(post as Parameters<typeof useActionStatus>[0]);
  const when = joinMeta([
    dateRange(edition.meetingStartsAt, edition.meetingEndsAt),
    countdown(edition.meetingStartsAt, now),
  ]);
  return (
    <AdminPage title="Planning" edition={edition} actions={actions}>
      <Stack gap={4}>
        {when ? <Text tone="muted">{when}</Text> : null}
        <TabsNav aria-label="Planning pages" variant="line" renderLink={routerRenderLink}>
          {TABS.map((t) => (
            <TabLink
              key={t.id}
              href={`/admin/editions/${edition.id}/planning${t.path}`}
              current={t.id === tab}
            >
              {t.label}
            </TabLink>
          ))}
        </TabsNav>
      </Stack>
      <FormStatus status={status} />
      {children}
    </AdminPage>
  );
}

/** A part of a plan page: its heading with what belongs beside it (a count, an Add button), then its content. */
export function PlanSection({
  id,
  title,
  aside,
  children,
}: {
  id: string;
  title: string;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Stack as="section" gap={3} aria-labelledby={id}>
      <div className="plan-section-head">
        <Title as="h2" size={4} id={id}>
          {title}
        </Title>
        {aside}
      </div>
      {children}
    </Stack>
  );
}

/** The form that changes a row of the plan, opened under it, with Remove (which asks first) at its foot. */
export function PlanEditor({
  id,
  name,
  noun,
  kind,
  onCancel,
  errors,
  post,
  children,
}: {
  id: string;
  /** The row's own name, for the question Remove asks. */
  name: string;
  /** What the row is, in Title Case: "Task". */
  noun: string;
  /** The end of the page's intents for it: "task" posts save-task and remove-task. */
  kind: string;
  onCancel: () => void;
  errors: FieldError[];
  post: unknown;
  children: ReactNode;
}) {
  return (
    <Stack gap={5}>
      <AdminForm
        intent={`save-${kind}`}
        fields={{ id }}
        submit={`Save ${noun}`}
        busy="Saving..."
        onCancel={onCancel}
        errors={errors}
        scope={`-${id}`}
        post={post}
        keepScroll
      >
        {children}
      </AdminForm>
      <div>
        <ConfirmForm
          intent={`remove-${kind}`}
          fields={{ id }}
          variant="default"
          keepScroll
          confirm={{ title: `Remove ${name}?`, action: `Remove ${noun}` }}
        >
          Remove<span className="cap-sr-only"> {name}</span>
        </ConfirmForm>
      </div>
    </Stack>
  );
}

/** One row of a plan list (a task, a contact, a meal): what it is, its Edit button, and its form under it when open. */
export function PlanRow({
  name,
  lead,
  done = false,
  open,
  onToggle,
  editor,
  children,
}: {
  name: string;
  /** What stands before the text: a task's checkbox. */
  lead?: ReactNode;
  done?: boolean;
  open: boolean;
  onToggle: () => void;
  editor: ReactNode;
  children: ReactNode;
}) {
  return (
    <li className="plan-row" data-done={done ? "" : undefined}>
      <div className="plan-row-line">
        {lead}
        <div className="plan-row-body">{children}</div>
        <EditToggle open={open} onToggle={onToggle} subject={name} />
      </div>
      {open ? <div className="plan-row-detail">{editor}</div> : null}
    </li>
  );
}
