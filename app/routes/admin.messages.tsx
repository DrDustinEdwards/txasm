import { Stack } from "capsomer/react/stack";
import { Form, useNavigation } from "react-router";
import { formatDate } from "capsomer/behavior/time";
import type { Route } from "./+types/admin.messages";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { readForm } from "@dustinedwards/site-runtime/body";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { requireAdmin } from "~/lib/auth.server";
import { getDataAccess } from "~/lib/data-access";
import { DATE_TIME } from "~/lib/format";
import { FORM_LIMIT, formError } from "~/lib/form.server";
import { pageTitle } from "~/lib/site-meta";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Messages"));
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const { actor } = await requireAdmin(request);
  const da = getDataAccess(context.get(cloudflareContext).env);
  return { rows: await da.contactMessages.list(actor) };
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
  const { rows } = loaderData;
  const submitting = useNavigation().state === "submitting";

  return (
    <Stack gap={6}>
      <h1 className="page-title">Messages</h1>
      {rows.length === 0 ? (
        <p>No messages yet.</p>
      ) : (
        <Stack as="ul" gap={4}>
          {rows.map((row) => (
            <li key={row.id} className="cap-panel">
              <div className="cap-panel-body cap-stack" data-gap="3">
                <div className="cap-spread">
                  <Stack gap={2}>
                    <h2 className="strong">{row.name}</h2>
                    <p className="small cap-muted">
                      {row.email} . {formatDate(row.createdAt, DATE_TIME)}
                    </p>
                  </Stack>
                  {row.handledAt ? (
                    <span className="cap-badge" data-variant="secondary">
                      Handled
                    </span>
                  ) : null}
                </div>
                <p style={{ whiteSpace: "pre-wrap" }}>{row.message}</p>
                <div className="cap-cluster">
                  <a
                    href={`mailto:${row.email}?subject=${encodeURIComponent("Your message to the Texas Branch ASM")}`}
                    className="cap-btn"
                  >
                    Reply by email
                  </a>
                  {row.handledAt ? null : (
                    <Form method="post">
                      <input type="hidden" name="id" value={row.id} />
                      <button type="submit" disabled={submitting} className="cap-btn">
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
    </Stack>
  );
}
