import { Text } from "capsomer/react/text";
import { useActionData } from "react-router";
import { useState } from "react";
import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { ButtonLink } from "capsomer/react/link";
import { Empty } from "capsomer/react/empty";
import { Pill } from "capsomer/react/status";
import { data } from "react-router";
import { formatDate } from "capsomer/behavior/time";
import type { Route } from "./+types/admin.messages";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { readForm } from "@dustinedwards/site-runtime/body";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { requireArea } from "~/lib/auth.server";
import { getDataAccess } from "~/lib/data-access";
import { DATE_MEDIUM, DATE_TIME } from "~/lib/format";
import { RowAction } from "~/components/confirm-form";
import { AdminList, type AdminListColumn } from "~/components/admin-list";
import { readListState, type ListShape } from "capsomer/behavior/admin-list";
import { FORM_LIMIT, formError } from "~/lib/form.server";
import { AdminPage } from "~/components/admin-page";
import { pageTitle } from "~/lib/site-meta";
import { useSiteLabels } from "~/lib/use-site-labels";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Messages"));
}

const PER_PAGE = 25;

/** The table's address: ?q=&show=waiting|handled&sort=&dir=&page=. The database reads it (da.contactMessages.page). */
const spec = {
  search: true,
  filters: [
    {
      key: "show",
      label: "Show",
      options: [
        { value: "all", label: "All Messages" },
        { value: "waiting", label: "Waiting" },
        { value: "handled", label: "Handled" },
      ],
    },
  ],
  sorts: { received: true, from: true, status: true },
  // The newest first; the home's "Messages Waiting" tile links to ?show=waiting.
  sort: { key: "received", dir: "desc" },
  perPage: PER_PAGE,
} as const satisfies ListShape;

export async function loader({ request, context }: Route.LoaderArgs) {
  const { actor } = await requireArea(request, "messages");
  const da = getDataAccess(context.get(cloudflareContext).env);
  const state = readListState(new URL(request.url), spec);
  const readPage = (page: number) =>
    da.contactMessages.page(actor, {
      q: state.q,
      show: state.filters.show as "all" | "waiting" | "handled",
      sort: state.sort as "received" | "from" | "status",
      dir: state.dir,
      limit: PER_PAGE,
      offset: (page - 1) * PER_PAGE,
    });
  let found = await readPage(state.page);
  const pageCount = Math.max(1, Math.ceil(found.total / PER_PAGE));
  // The last row of the last page was just handled: the page before it is shown, not an empty table.
  if (found.rows.length === 0 && found.total > 0) found = await readPage(pageCount);
  const everyMessage = state.q
    ? (
        await da.contactMessages.page(actor, {
          ...state,
          q: "",
          show: "all",
          sort: "received",
          dir: "desc",
          limit: 1,
          offset: 0,
        })
      ).total
    : found.counts.all;
  return {
    list: {
      state: { ...state, page: Math.min(state.page, pageCount) },
      counts: { show: found.counts },
      total: found.total,
      all: everyMessage,
      pageCount,
      rows: found.rows,
    },
  };
}

export async function action({ request, context }: Route.ActionArgs) {
  const { actor } = await requireArea(request, "messages");
  const da = getDataAccess(context.get(cloudflareContext).env);
  const form = await readForm(request, FORM_LIMIT);
  const intent = form.get("intent");
  try {
    if (intent === "handled") {
      await da.contactMessages.markHandled(actor, String(form.get("id") ?? ""));
      return { ok: "Marked handled." };
    }
    if (intent === "bulkHandled") {
      const done = await da.contactMessages.markManyHandled(actor, form.getAll("ids").map(String));
      return { ok: `${done} marked handled.` };
    }
    return data({ error: "Unknown action." }, { status: 400 });
  } catch (error) {
    return formError(error);
  }
}

export default function Messages({ loaderData }: Route.ComponentProps) {
  const labels = useSiteLabels();
  const { list } = loaderData;
  const status = useActionStatus(useActionData<typeof action>());
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  type Row = (typeof list.rows)[number];
  const toggle = (id: string) =>
    setOpen((now) => {
      const next = new Set(now);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const mailto = (row: Row) =>
    `mailto:${row.email}?subject=${encodeURIComponent(`Your message to the ${labels.name}`)}`;

  const columns: AdminListColumn<Row>[] = [
    {
      key: "from",
      header: "From",
      sortable: true,
      cell: (row) => (
        <>
          <button
            type="button"
            className="cap-btn"
            data-variant="link"
            aria-expanded={open.has(row.id)}
            onClick={() => toggle(row.id)}
          >
            {row.name}
          </button>
          <span className="sub">{row.email}</span>
          <span className="sub phone-sub">
            <span className="clamp-2">{row.message}</span>
          </span>
        </>
      ),
    },
    {
      key: "message",
      header: "Message",
      drop: 1,
      cell: (row) => <span className="clamp-2">{row.message}</span>,
    },
    {
      key: "received",
      header: "Received",
      sortable: true,
      phone: "key",
      cell: (row) => <span className="nowrap">{formatDate(row.createdAt, DATE_MEDIUM)}</span>,
    },
    {
      key: "status",
      header: "Status",
      sortable: true,
      phone: "status",
      cell: (row) =>
        row.handledAt ? <Pill tone="ok">Handled</Pill> : <Pill tone="warn">Waiting</Pill>,
    },
  ];

  return (
    <AdminPage title="Messages">
      <FormStatus status={status} />
      <AdminList
        base="/admin/messages"
        spec={spec}
        view={list}
        columns={columns}
        caption="Messages"
        noun="messages"
        searchLabel="Search Messages"
        rowName={(row) => row.name}
        rowAction={(row) => (
          <ButtonLink to={mailto(row)} size="sm" reloadDocument>
            Reply<span className="cap-sr-only"> to {row.name}</span>
          </ButtonLink>
        )}
        rowDetail={(row) =>
          open.has(row.id) ? (
            <div className="message-open">
              <p className="pre-wrap">{row.message}</p>
              <Text size="small" tone="muted">
                Received {formatDate(row.createdAt, DATE_TIME)}
              </Text>
              {row.handledAt ? null : (
                <div className="cap-cluster">
                  <RowAction intent="handled" fields={{ id: row.id }}>
                    Mark Handled
                  </RowAction>
                </div>
              )}
            </div>
          ) : null
        }
        empty={<Empty kind="nothing-yet" title="No messages yet." />}
        bulk={{
          id: "message-bulk",
          action: "/admin/messages",
          actions: [{ id: "bulkHandled", label: "Mark Handled", submit: true }],
        }}
      />
    </AdminPage>
  );
}
