import { Field } from "capsomer/react/field";
import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { Stack } from "capsomer/react/stack";
import { Text } from "capsomer/react/text";
import { Empty } from "capsomer/react/empty";
import { Disclosure } from "capsomer/react/disclosure";
import { Link } from "capsomer/react/link";
import { Pill } from "capsomer/react/status";
import { RichText } from "capsomer/react/trusted-html";
import { TextField } from "capsomer/react/field";
import { Form, useActionData, useNavigation } from "react-router";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { formatDate } from "capsomer/behavior/time";
import { AdminPage } from "~/components/admin-page";
import { PageFind } from "~/components/page-find";
import { htmlToText, plural } from "@drdustinedwards/site-helpers/text";
import type { Route } from "./+types/admin.editions.$editionId.presenters";
import { pageTitle } from "~/lib/site-meta";
import { requireChairEdition, requireChairForm } from "~/lib/auth.server";
import { env } from "cloudflare:workers";
import { DATE_TIME } from "~/lib/format";
import { formError } from "~/lib/form.server";
import { remindPresenters } from "~/lib/outreach.server";
import "capsomer/disclosure.css";
import "~/styles/admin-pages.css";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Presenters"));
}

const SHOWS = ["all", "unregistered", "registered"] as const;
const SHOW_LABELS: Record<(typeof SHOWS)[number], string> = {
  all: "All presenters",
  unregistered: "Not registered",
  registered: "Registered",
};

export async function loader({ request, params }: Route.LoaderArgs) {
  const { actor, da, edition } = await requireChairEdition(request, params.editionId);
  const url = new URL(request.url);
  const q = (url.searchParams.get("q") ?? "").trim().slice(0, 80);
  const show = SHOWS.find((known) => known === url.searchParams.get("show")) ?? "all";
  const [rows, emailed] = await Promise.all([
    da.presenters.listForEdition(actor, edition.id),
    da.emailLog.lastSent(actor, edition.id, "presenter_reminder"),
  ]);
  const all = rows.flatMap((abs) => abs.presenters.map((p) => ({ ...p, abstract: abs })));
  const counts = {
    all: all.length,
    unregistered: all.filter((p) => !p.registrationId).length,
    registered: all.filter((p) => p.registrationId).length,
  };
  const needle = q.toLowerCase();
  const matching = rows
    .map((abs) => ({
      ...abs,
      presenters: abs.presenters.filter(
        (p) =>
          (show === "all" || (show === "registered") === Boolean(p.registrationId)) &&
          (!needle ||
            `${p.name} ${htmlToText(abs.title)} ${abs.code ?? ""}`.toLowerCase().includes(needle)),
      ),
    }))
    .filter((abs) => abs.presenters.length > 0);
  return {
    edition,
    rows: matching.map((abs) => ({
      ...abs,
      presenters: abs.presenters.map((p) => ({
        ...p,
        // Never the address itself: a chair finds a person by name; the mail goes by the server.
        email: undefined,
        hasEmail: p.email !== null,
        emailed: p.email ? (emailed.get(p.email) ?? null) : null,
      })),
    })),
    q,
    show,
    counts,
  };
}

export async function action({ request, params }: Route.ActionArgs) {
  const { actor, da, form, intent } = await requireChairForm(request, params.editionId);
  if (intent !== "remind") return { error: "Unknown action." };
  const subject = String(form.get("subject") ?? "").trim();
  const message = String(form.get("message") ?? "").trim();
  if (!subject || !message) return { error: "Write a subject and a message." };
  try {
    const edition = await da.editions.getById(actor, params.editionId);
    const result = await remindPresenters(env, da, actor, edition, { subject, message });
    return { ok: result.summary };
  } catch (error) {
    return formError(error);
  }
}

export default function EditionPresenters({ loaderData }: Route.ComponentProps) {
  const { edition, rows, q, show, counts } = loaderData;
  const status = useActionStatus(useActionData<typeof action>());
  const busy = useNavigation().state === "submitting";
  const base = `/admin/editions/${edition.id}`;
  return (
    <AdminPage title="Presenters" edition={edition}>
      <FormStatus status={status} />
      {counts.all === 0 ? (
        <Empty
          kind="nothing-yet"
          title="No abstract has been accepted yet."
          action={<Link to={`${base}/decisions`}>Record decisions</Link>}
        />
      ) : (
        <>
          <Text size="small" tone="muted">
            {counts.registered} of {counts.all} presenters have registered. A presenter counts as
            registered when an active registration, not refunded, has their email address or belongs
            to the same person.
          </Text>
          <PageFind
            base={`${base}/presenters`}
            q={q}
            show={show}
            labelFor="Find a presenter, a title or a code"
            placeholder="Find a presenter, a title or a code"
            shows={SHOWS.map((key) => ({ key, label: SHOW_LABELS[key], count: counts[key] }))}
          />
          {counts.unregistered > 0 ? (
            <Disclosure
              summary={`Email the ${plural(counts.unregistered, "presenter")} who have not registered`}
              size="sm"
              marker="triangle"
            >
              <Stack as={Form} method="post" gap={3} noValidate>
                <input type="hidden" name="intent" value="remind" />
                <TextField id="subject" name="subject" label="Subject" type="text" required />
                <Field label="Message">
                  <textarea
                    id="message"
                    name="message"
                    rows={5}
                    maxLength={4000}
                    required
                    className="cap-input"
                  />
                </Field>
                <Text size="small" tone="muted">
                  The link to register for {edition.name} is added under your message.
                </Text>
                <div>
                  <button
                    type="submit"
                    disabled={busy}
                    className="cap-btn"
                    data-variant="primary"
                    data-size="sm"
                  >
                    Send
                  </button>
                </div>
              </Stack>
            </Disclosure>
          ) : null}
          {rows.length === 0 ? (
            <Empty kind="no-match" title="No presenter matches." />
          ) : (
            <ul className="divided" aria-label="Accepted abstracts and their presenters">
              {rows.map((abs) => (
                <li key={abs.abstractId} className="row-pad">
                  <Stack gap={2}>
                    <Text as="span" weight="strong">
                      {abs.code ? `${abs.code}. ` : ""}
                      <RichText as="span" html={abs.title} fallback="Untitled abstract" />
                    </Text>
                    <ul className="plain-lines" aria-label="Presenters">
                      {abs.presenters.map((p) => (
                        <li key={p.key} className="cap-cluster">
                          <Text as="span">{p.name}</Text>
                          {p.registrationId ? (
                            <Pill tone="ok">
                              <Link to={`${base}/registrations?q=${encodeURIComponent(p.name)}`}>
                                Registered
                              </Link>
                            </Pill>
                          ) : (
                            <Pill tone="warn">Not registered</Pill>
                          )}
                          {!p.registrationId && !p.hasEmail ? (
                            <Text as="span" size="small" tone="muted">
                              No email address on file
                            </Text>
                          ) : null}
                          {p.emailed ? (
                            <Text as="span" size="small" tone="muted">
                              {p.emailed.outcome === "sent"
                                ? `Emailed ${formatDate(new Date(p.emailed.at), DATE_TIME)}`
                                : p.emailed.outcome === "failed"
                                  ? `Email failed ${formatDate(new Date(p.emailed.at), DATE_TIME)}`
                                  : `Not delivered, email is off (${formatDate(new Date(p.emailed.at), DATE_TIME)})`}
                            </Text>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  </Stack>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </AdminPage>
  );
}
