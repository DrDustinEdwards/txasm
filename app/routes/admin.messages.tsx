import { Stack } from "capsomer/react/stack";
import { Text } from "capsomer/react/text";
import { Empty } from "capsomer/react/empty";
import { Pill } from "capsomer/react/status";
import { Link } from "capsomer/react/link";
import { Panel } from "capsomer/react/panel";
import { data } from "react-router";
import { RowAction } from "~/components/confirm-form";
import { formatDate } from "capsomer/behavior/time";
import type { Route } from "./+types/admin.messages";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { readForm } from "@dustinedwards/site-runtime/body";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { requireArea } from "~/lib/auth.server";
import { getDataAccess } from "~/lib/data-access";
import { MESSAGES_PER_PAGE } from "~/lib/data-access/contact";
import { DATE_TIME, joinMeta } from "~/lib/format";
import { FORM_LIMIT, formError } from "~/lib/form.server";
import { AdminPage } from "~/components/admin-page";
import { pageTitle } from "~/lib/site-meta";
import { useSiteLabels } from "~/lib/use-site-labels";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Messages"));
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const { actor } = await requireArea(request, "messages");
  const da = getDataAccess(context.get(cloudflareContext).env);
  const params = new URL(request.url).searchParams;
  const page = Math.min(Math.max(Number(params.get("page")) || 1, 1), 1000);
  // The home's "Messages Waiting" tile: only the ones nobody has marked handled.
  const waiting = params.get("show") === "waiting";
  const { rows, more } = await da.contactMessages.list(actor, {
    limit: MESSAGES_PER_PAGE,
    offset: (page - 1) * MESSAGES_PER_PAGE,
    waiting,
  });
  return { rows, more, page, waiting };
}

export async function action({ request, context }: Route.ActionArgs) {
  const { actor } = await requireArea(request, "messages");
  const da = getDataAccess(context.get(cloudflareContext).env);
  const form = await readForm(request, FORM_LIMIT);
  if (form.get("intent") !== "handled") return data({ error: "Unknown action." }, { status: 400 });
  try {
    await da.contactMessages.markHandled(actor, String(form.get("id") ?? ""));
    return { ok: "Marked handled." };
  } catch (error) {
    return formError(error);
  }
}

export default function Messages({ loaderData }: Route.ComponentProps) {
  const labels = useSiteLabels();
  const { rows, more, page, waiting } = loaderData;
  const keep = waiting ? "&show=waiting" : "";

  return (
    <AdminPage title="Messages">
      <nav aria-label="Show" className="cap-cluster filter-links">
        <Link to="?" aria-current={waiting ? undefined : "page"}>
          All
        </Link>
        <Link to="?show=waiting" aria-current={waiting ? "page" : undefined}>
          Waiting
        </Link>
      </nav>
      {rows.length === 0 ? (
        <Empty
          kind="nothing-yet"
          title={waiting ? "No messages are waiting." : "No messages yet."}
        />
      ) : (
        <Stack as="ul" gap={4}>
          {rows.map((row) => (
            <li key={row.id}>
              <Panel
                title={row.name}
                actions={
                  row.handledAt ? <Pill tone="ok">Handled</Pill> : <Pill tone="warn">Waiting</Pill>
                }
              >
                <Stack gap={3}>
                  <Text size="small" tone="muted">
                    {joinMeta([row.email, formatDate(row.createdAt, DATE_TIME)])}
                  </Text>
                  <p className="pre-wrap">{row.message}</p>
                  <div className="cap-cluster">
                    <a
                      href={`mailto:${row.email}?subject=${encodeURIComponent(`Your message to the ${labels.name}`)}`}
                      className="cap-btn"
                      data-size="sm"
                    >
                      Reply by email
                    </a>
                    {row.handledAt ? null : (
                      <RowAction intent="handled" fields={{ id: row.id }}>
                        Mark handled
                      </RowAction>
                    )}
                  </div>
                </Stack>
              </Panel>
            </li>
          ))}
        </Stack>
      )}
      {page > 1 || more ? (
        <nav aria-label="Pages" className="cap-cluster">
          {page > 1 ? (
            <Link to={page === 2 ? (waiting ? "?show=waiting" : "?") : `?page=${page - 1}${keep}`}>
              Newer
            </Link>
          ) : null}
          {more ? <Link to={`?page=${page + 1}${keep}`}>Older</Link> : null}
        </nav>
      ) : null}
    </AdminPage>
  );
}
