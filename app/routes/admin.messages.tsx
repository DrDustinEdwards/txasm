import { Stack } from "capsomer/react/stack";
import { Text } from "capsomer/react/text";
import { Empty } from "capsomer/react/empty";
import { Pill } from "capsomer/react/status";
import { Link } from "capsomer/react/link";
import { Form, useNavigation } from "react-router";
import { formatDate } from "capsomer/behavior/time";
import type { Route } from "./+types/admin.messages";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { readForm } from "@dustinedwards/site-runtime/body";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { requireAdmin } from "~/lib/auth.server";
import { getDataAccess } from "~/lib/data-access";
import { MESSAGES_PER_PAGE } from "~/lib/data-access/contact";
import { DATE_TIME } from "~/lib/format";
import { FORM_LIMIT, formError } from "~/lib/form.server";
import { pageTitle } from "~/lib/site-meta";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Messages"));
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const { actor } = await requireAdmin(request);
  const da = getDataAccess(context.get(cloudflareContext).env);
  const page = Math.min(
    Math.max(Number(new URL(request.url).searchParams.get("page")) || 1, 1),
    1000,
  );
  const { rows, more } = await da.contactMessages.list(actor, {
    limit: MESSAGES_PER_PAGE,
    offset: (page - 1) * MESSAGES_PER_PAGE,
  });
  return { rows, more, page, waiting: await da.contactMessages.waiting(actor) };
}

export async function action({ request, context }: Route.ActionArgs) {
  const { actor } = await requireAdmin(request);
  const da = getDataAccess(context.get(cloudflareContext).env);
  const form = await readForm(request, FORM_LIMIT);
  try {
    await da.contactMessages.markHandled(actor, String(form.get("id") ?? ""));
    return { ok: "Marked handled." };
  } catch (error) {
    return formError(error);
  }
}

export default function Messages({ loaderData }: Route.ComponentProps) {
  const { rows, more, page, waiting } = loaderData;
  const submitting = useNavigation().state === "submitting";

  return (
    <Stack gap={6}>
      <Stack as="header" gap={3}>
        <h1 className="page-title">Messages</h1>
        <Text size="small" tone="muted">
          Sent from the contact page. {waiting === 0 ? "None" : waiting} waiting for an answer.
        </Text>
      </Stack>
      {rows.length === 0 ? (
        <Empty kind="nothing-yet" title="No messages yet." />
      ) : (
        <Stack as="ul" gap={4}>
          {rows.map((row) => (
            <li key={row.id} className="cap-panel">
              <div className="cap-panel-body cap-stack" data-gap="3">
                <div className="cap-spread">
                  <Stack gap={1}>
                    <h2>
                      <strong>{row.name}</strong>
                    </h2>
                    <Text size="small" tone="muted">
                      {row.email} {"\u00b7"} {formatDate(row.createdAt, DATE_TIME)}
                    </Text>
                  </Stack>
                  {row.handledAt ? (
                    <Pill tone="ok">Handled</Pill>
                  ) : (
                    <Pill tone="warn">Waiting</Pill>
                  )}
                </div>
                <p className="pre-wrap">{row.message}</p>
                <div className="cap-cluster">
                  <a
                    href={`mailto:${row.email}?subject=${encodeURIComponent("Your message to the Texas Branch ASM")}`}
                    className="cap-btn"
                    data-size="sm"
                  >
                    Reply by email
                  </a>
                  {row.handledAt ? null : (
                    <Form method="post">
                      <input type="hidden" name="id" value={row.id} />
                      <button
                        type="submit"
                        disabled={submitting}
                        className="cap-btn"
                        data-variant="link"
                        data-size="sm"
                      >
                        Mark handled
                      </button>
                    </Form>
                  )}
                </div>
              </div>
            </li>
          ))}
        </Stack>
      )}
      {page > 1 || more ? (
        <nav aria-label="Pages" className="cap-cluster">
          {page > 1 ? <Link to={page === 2 ? "?" : `?page=${page - 1}`}>Newer</Link> : null}
          {more ? <Link to={`?page=${page + 1}`}>Older</Link> : null}
        </nav>
      ) : null}
    </Stack>
  );
}
