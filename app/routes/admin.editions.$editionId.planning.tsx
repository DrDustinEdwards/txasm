import type { ReactNode } from "react";
import {
  useActionData,
  useFetcher,
  useRouteLoaderData,
  useSearchParams,
  useSubmit,
} from "react-router";
import { env } from "cloudflare:workers";
import { formatDate } from "capsomer/behavior/time";
import { Empty } from "capsomer/react/empty";
import { ButtonLink, Link, routerRenderLink } from "capsomer/react/link";
import { NativeSelect } from "capsomer/react/select-native";
import { Stack } from "capsomer/react/stack";
import { Pill } from "capsomer/react/status";
import { TabLink, TabsNav } from "capsomer/react/tabs";
import { Text } from "capsomer/react/text";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import type { Route } from "./+types/admin.editions.$editionId.planning";
import { AdminForm } from "~/components/admin-form";
import { AddPanel, PanelButton, useAddPanel, useEditPanels } from "~/components/form-layout";
import { ListSection } from "~/components/list-section";
import { IntentForm } from "~/components/intent-form";
import { CopyPlanPanel } from "~/components/plan-copy";
import { OwnerNames, TaskFields } from "~/components/plan-fields";
import { PlanLinks } from "~/components/plan-links";
import { PlanEditor, PlanningPage, PlanRow } from "~/components/planning-page";
import { navFor, type NavWho } from "~/lib/admin-nav";
import { requireMeetingRead } from "~/lib/auth.server";
import { can, getDataAccess } from "~/lib/data-access";
import { fieldErrorsOf } from "~/lib/field-errors";
import { formError } from "~/lib/form.server";
import { centralDay } from "~/lib/format";
import {
  byDue,
  countViews,
  inView,
  isOverdue,
  PLAN_AREA_LABELS,
  PLAN_AREAS,
  PLAN_PAGES,
  PLAN_PARTS,
  planPageHref,
  TASK_VIEWS,
} from "~/lib/planning";
import { planForm, planMeeting, readLink, readTask } from "~/lib/planning-form.server";
import { pageTitle } from "~/lib/site-meta";
import type { Invitation } from "~/lib/vocab";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Planning"));
}

// A typed day as the page writes it. Noon UTC is the same day in Texas.
const dayText = (day: string) => formatDate(`${day}T12:00:00Z`, { style: "medium", zone: "UTC" });

/** "2 confirmed, 1 invited"; empty when no invitation is tracked. */
const invitationText = (tally: Partial<Record<Invitation, number>>) =>
  (["confirmed", "invited", "declined"] as const)
    .flatMap((status) => (tally[status] ? `${tally[status]} ${status}` : []))
    .join(", ");

export async function loader({ request, params }: Route.LoaderArgs) {
  const { actor } = await requireMeetingRead(request, params.editionId);
  const { planning } = getDataAccess(env);
  const [edition, all, names, emptyParts, sources, links, invitations] = await Promise.all([
    planMeeting(actor, params.editionId),
    planning.tasks(actor, params.editionId),
    planning.ownerNames(actor, params.editionId),
    planning.emptyParts(actor, params.editionId),
    planning.copySources(actor, params.editionId),
    planning.links(actor, params.editionId),
    planning.invitations(actor, params.editionId),
  ]);
  const now = Date.now();
  const today = centralDay(new Date(now));
  const search = new URL(request.url).searchParams;
  const view = TASK_VIEWS.find((v) => v.id === search.get("show"))?.id ?? "all";
  const owners = [...new Set(all.flatMap((task) => task.owner ?? []))].sort((a, b) =>
    a.localeCompare(b),
  );
  const owner = owners.find((name) => name === search.get("owner")) ?? null;
  const theirs = owner === null ? all : all.filter((task) => task.owner === owner);
  const areas = PLAN_AREAS.flatMap((area) => {
    const own = theirs.filter((task) => task.area === area);
    const shown = own.filter((task) => inView(task, view, today)).sort(byDue);
    if (shown.length === 0) return [];
    return {
      area,
      total: own.length,
      done: own.filter((task) => task.doneAt).length,
      tasks: shown.map((task) => ({
        ...task,
        done: task.doneAt !== null,
        dueText: task.dueOn && dayText(task.dueOn),
        overdue: isOverdue(task, today),
      })),
    };
  });
  return {
    edition,
    now,
    areas,
    links,
    invitations: invitations && [
      { page: "speakers", label: "Speakers", text: invitationText(invitations.speakers) },
      { page: "program", label: "Moderators", text: invitationText(invitations.moderators) },
    ],
    view,
    counts: countViews(theirs, today),
    owner,
    owners,
    empty: all.length === 0,
    suggested: [...new Set([...owners, ...names])],
    copy: { parts: sources.length > 0 ? emptyParts : [], sources },
    // The checklist's due dates need the meeting's start, which an officer with the Meetings area sets.
    canSetDates: can(actor, "meetings", params.editionId),
  };
}

export async function action({ request, params }: Route.ActionArgs) {
  const { editionId } = params;
  const { actor, planning, form, id, intent, run } = await planForm(request, editionId);
  try {
    if (intent === "done") {
      await planning.setDone(actor, editionId, id ?? "", form.get("done") !== null);
      return null;
    }
    if (intent === "step") {
      const step = { at: Number(form.get("at")), title: String(form.get("title") ?? "") };
      await planning.setStepDone(actor, editionId, id ?? "", step, form.get("done") !== null);
      return null;
    }
    if (intent === "load") {
      const { added } = await planning.loadChecklist(actor, editionId);
      return { ok: `${added} tasks added.` };
    }
    if (intent === "copy") {
      const asked = form.getAll("part").map(String);
      const { shift, copied } = await planning.copyFrom(
        actor,
        editionId,
        String(form.get("from") ?? ""),
        PLAN_PARTS.filter((part) => asked.includes(part)),
        form.get("owners") !== null,
      );
      const dates =
        shift === null ? " Dates were left blank: both meetings need a start date." : "";
      return { ok: `Copied: ${copied.join(", ")}.${dates}` };
    }
  } catch (error) {
    return formError(error);
  }
  return run({
    "save-task": () => planning.saveTask(actor, editionId, id, readTask(form)),
    "remove-task": () => planning.removeTask(actor, editionId, id ?? ""),
    "save-link": () => planning.saveLink(actor, editionId, id, readLink(form)),
    "remove-link": () => planning.removeLink(actor, editionId, id ?? ""),
  });
}

/** A checkbox that saves at once, shows the new state while it does, and is taken back by a second press. */
function TickBox({
  fields,
  checked,
  name,
  children,
}: {
  fields: Record<string, string | number>;
  checked: boolean;
  /** What it ticks, where no words stand beside it. */
  name?: string;
  children?: ReactNode;
}) {
  const fetcher = useFetcher<typeof action>();
  const sending = fetcher.formData;
  const done = sending ? sending.has("done") : checked;
  const refused = fetcher.data && "error" in fetcher.data ? fetcher.data.error : null;
  return (
    <fetcher.Form method="post" className="plan-done">
      {Object.entries(fields).map(([key, value]) => (
        <input key={key} type="hidden" name={key} value={value} />
      ))}
      <label>
        <input
          type="checkbox"
          name="done"
          className="cap-check"
          checked={done}
          aria-label={name && `Done: ${name}`}
          onChange={(e) => {
            const body = new FormData(e.currentTarget.form!);
            void fetcher.submit(body, { method: "post" });
          }}
        />
        {children}
      </label>
      {refused ? <span role="alert">{refused}</span> : null}
    </fetcher.Form>
  );
}

export default function PlanningTasks({ loaderData }: Route.ComponentProps) {
  const { edition, now, areas, view, counts, owner, owners, empty, copy } = loaderData;
  const actionData = useActionData<typeof action>();
  const [search] = useSearchParams();
  const submit = useSubmit();
  const { open, toggle } = useEditPanels(actionData);
  const add = useAddPanel(actionData, "save-task");
  const copying = useAddPanel(actionData, "copy", search.has("copy"));
  const errors = fieldErrorsOf(actionData);
  const base = `/admin/editions/${edition.id}/planning`;

  // The pages this person may open, from the menu's own rules: a task about any other page shows no link.
  const who = useRouteLoaderData<NavWho>("routes/admin.layout");
  const menu = who ? navFor(who, edition.id) : [];
  const planPageOf = (id: string | null) => {
    const page = PLAN_PAGES.find((p) => p.id === id);
    const to =
      page &&
      (planPageHref(page.id, edition.id) ?? menu.find((l) => l.id === `meeting:${page.id}`)?.href);
    return page && to ? { to, label: page.label } : null;
  };

  const invited = (loaderData.invitations ?? []).flatMap((row) => {
    const to = planPageOf(row.page)?.to;
    return to && row.text ? { ...row, to } : [];
  });

  const canCopy = copy.parts.length > 0;
  const copyButton = canCopy ? (
    <PanelButton panel={copying}>Copy Another Meeting</PanelButton>
  ) : null;
  const viewHref = (id: string) => {
    const query = new URLSearchParams();
    if (id !== "all") query.set("show", id);
    if (owner) query.set("owner", owner);
    return query.size > 0 ? `${base}?${query}` : base;
  };

  const planLinks = <PlanLinks links={loaderData.links} errors={errors} post={actionData} />;
  return (
    <PlanningPage
      edition={edition}
      tab="tasks"
      now={now}
      post={actionData}
      actions={
        <>
          {empty ? null : copyButton}
          <PanelButton panel={add} primary={!empty}>
            Add Task
          </PanelButton>
        </>
      }
    >
      <OwnerNames names={loaderData.suggested} />
      {canCopy ? <CopyPlanPanel panel={copying} sources={copy.sources} parts={copy.parts} /> : null}
      <AddPanel open={add.open} title="Add Task" id="add-task">
        <AdminForm
          intent="save-task"
          submit="Add Task"
          busy="Adding..."
          onCancel={add.hide}
          errors={errors}
          scope="-task"
          post={actionData}
        >
          <TaskFields errors={errors} />
        </AdminForm>
      </AddPanel>

      {/* With no tasks the way to start leads, and the links follow it. */}
      {empty ? null : planLinks}
      {empty ? (
        <>
          <Empty
            kind="nothing-yet"
            title="No tasks yet."
            action={
              <Stack gap={3}>
                {edition.meetingStartsAt ? (
                  <div className="cap-cluster plan-start">
                    <IntentForm intent="load" submit="Load Checklist" busy="Loading..." />
                    {copyButton}
                  </div>
                ) : (
                  <>
                    <Text>The checklist sets its due dates from the day the meeting starts.</Text>
                    <div className="cap-cluster plan-start">
                      {loaderData.canSetDates ? (
                        <ButtonLink to={`/admin/editions/${edition.id}/settings`} variant="primary">
                          Set the Meeting Dates
                        </ButtonLink>
                      ) : null}
                      {copyButton}
                    </div>
                  </>
                )}
              </Stack>
            }
          />
          {planLinks}
        </>
      ) : (
        <>
          <div className="plan-filters">
            <TabsNav aria-label="Show tasks" variant="pill" size="sm" renderLink={routerRenderLink}>
              {TASK_VIEWS.map((v) => (
                <TabLink
                  key={v.id}
                  href={viewHref(v.id)}
                  current={v.id === view}
                  count={counts[v.id]}
                >
                  {v.label}
                </TabLink>
              ))}
            </TabsNav>
            {owners.length > 0 ? (
              <form method="get" action={base} role="search" aria-label="Filter tasks by owner">
                {view === "all" ? null : <input type="hidden" name="show" value={view} />}
                <NativeSelect
                  key={owner ?? ""}
                  name="owner"
                  aria-label="Owner"
                  defaultValue={owner ?? ""}
                  onChange={(e) => void submit(e.currentTarget.form, { preventScrollReset: true })}
                  options={[
                    { value: "", label: "All Owners" },
                    ...owners.map((name) => ({ value: name, label: name })),
                  ]}
                />
              </form>
            ) : null}
          </div>
          {areas.length === 0 ? <Empty kind="no-match" title="No tasks here." /> : null}
          {areas.map((group) => (
            <ListSection
              key={group.area}
              id={`area-${group.area}`}
              title={PLAN_AREA_LABELS[group.area]}
              aside={
                <Text as="span" size="small" tone="muted">
                  {group.done} of {group.total} done
                </Text>
              }
            >
              {group.area === "speakers" && invited.length > 0 ? (
                <Text size="small" className="plan-meta">
                  {invited.map((row) => (
                    <span key={row.page}>
                      <Link to={row.to}>{row.label}</Link> {row.text}
                    </span>
                  ))}
                </Text>
              ) : null}
              <ul className="plan-list">
                {group.tasks.map((task) => {
                  const page = planPageOf(task.page);
                  return (
                    <PlanRow
                      key={task.id}
                      name={task.title}
                      done={task.done}
                      lead={
                        <TickBox
                          fields={{ intent: "done", id: task.id }}
                          checked={task.done}
                          name={task.title}
                        />
                      }
                      open={open.has(task.id)}
                      onToggle={() => toggle(task.id)}
                      editor={
                        <PlanEditor
                          id={task.id}
                          name={task.title}
                          noun="Task"
                          kind="task"
                          onCancel={() => toggle(task.id)}
                          errors={errors}
                          post={actionData}
                        >
                          <TaskFields row={task} errors={errors} />
                        </PlanEditor>
                      }
                    >
                      <span className="plan-name">{task.title}</span>
                      <span className="plan-meta">
                        {task.overdue ? <Pill tone="warn">Overdue</Pill> : null}
                        {task.dueText ? <span className="tabular">{task.dueText}</span> : null}
                        {task.owner ? <span>{task.owner}</span> : null}
                        {page ? <Link to={page.to}>{page.label}</Link> : null}
                      </span>
                      {task.note ? <span className="plan-note">{task.note}</span> : null}
                      {task.steps ? (
                        <ul className="plan-steps" aria-label={`Steps: ${task.title}`}>
                          {task.steps.map((step, at) => (
                            <li key={`${at} ${step.title}`}>
                              <TickBox
                                fields={{ intent: "step", id: task.id, at, title: step.title }}
                                checked={step.done}
                              >
                                <span>{step.title}</span>
                              </TickBox>
                            </li>
                          ))}
                        </ul>
                      ) : null}
                    </PlanRow>
                  );
                })}
              </ul>
            </ListSection>
          ))}
        </>
      )}
    </PlanningPage>
  );
}
