import { ConfirmButton } from "~/components/confirm-button";
import { Field } from "capsomer/react/field";
import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { Stack } from "capsomer/react/stack";
import { Text } from "capsomer/react/text";
import { Empty } from "capsomer/react/empty";
import { Disclosure } from "capsomer/react/disclosure";
import { Link, ButtonLink } from "capsomer/react/link";
import { Pill } from "capsomer/react/status";
import { RichText } from "capsomer/react/trusted-html";
import { TextField } from "capsomer/react/field";
import { Form, useActionData, useNavigation } from "react-router";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { formatDate } from "capsomer/behavior/time";
import { AdminPage } from "~/components/admin-page";
import { AdminList, type AdminListColumn } from "~/components/admin-list";
import { queryList, type ListSpec } from "capsomer/behavior/admin-list";
import { htmlToText } from "@drdustinedwards/site-helpers/text";
import type { Route } from "./+types/admin.editions.$editionId.presenters";
import { pageTitle } from "~/lib/site-meta";
import { requireChairEdition, requireChairForm } from "~/lib/auth.server";
import { env } from "cloudflare:workers";
import { DATE_TIME } from "~/lib/format";
import { formError } from "~/lib/form.server";
import { emailPresenterTimes, remindPresenters } from "~/lib/outreach.server";
import "capsomer/disclosure.css";
import "~/styles/admin-pages.css";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Presenters"));
}

type PresenterRow = {
  id: string;
  name: string;
  abstractId: string;
  code: string | null;
  title: string;
  registered: boolean;
  registrationId: string | null;
  hasEmail: boolean;
  emailed: { at: Date | number | string; outcome: string } | null;
};

/** The table's address: ?q=&show=&sort=&dir=&page=. One row for each presenter of each accepted abstract. */
const spec: ListSpec<PresenterRow> = {
  search: (row) => `${row.name} ${htmlToText(row.title)} ${row.code ?? ""}`,
  filters: [
    {
      key: "show",
      label: "Show",
      options: [
        { value: "all", label: "All Presenters", test: () => true },
        { value: "unregistered", label: "Not Registered", test: (row) => !row.registered },
        { value: "registered", label: "Registered", test: (row) => row.registered },
      ],
    },
  ],
  sorts: {
    name: (row) => row.name,
    code: (row) => row.code,
    title: (row) => htmlToText(row.title),
    registration: (row) => (row.registered ? 1 : 0),
  },
  sort: { key: "name", dir: "asc" },
  perPage: 50,
};

export async function loader({ request, params }: Route.LoaderArgs) {
  const { actor, da, edition } = await requireChairEdition(request, params.editionId);
  const [abstracts, emailed] = await Promise.all([
    da.presenters.listForEdition(actor, edition.id),
    da.emailLog.lastSent(actor, edition.id, "presenter_reminder"),
  ]);
  // Never the address itself: a chair finds a person by name; the mail goes by the server.
  const rows: PresenterRow[] = abstracts.flatMap((abs) =>
    abs.presenters.map((p) => ({
      id: p.key,
      name: p.name,
      abstractId: abs.abstractId,
      code: abs.code,
      title: abs.title,
      registered: Boolean(p.registrationId),
      registrationId: p.registrationId,
      hasEmail: p.email !== null,
      emailed: p.email ? (emailed.get(p.email) ?? null) : null,
    })),
  );
  const { matching: _matching, ...list } = queryList(rows, new URL(request.url), spec);
  // Who the reminder reaches: each unregistered presenter with an address once, however many abstracts they present.
  const unregistered = new Set(
    abstracts.flatMap((abs) =>
      abs.presenters.flatMap((p) => (!p.registrationId && p.email ? [p.email] : [])),
    ),
  ).size;
  // The abstracts with a slot on the published program: the ones whose presenters can be sent their times.
  const slots = await da.program.slotsFor(abstracts.map((abs) => abs.abstractId));
  return {
    edition,
    list,
    registered: rows.filter((row) => row.registered).length,
    unregistered,
    scheduled: slots.size,
  };
}

export async function action({ request, params }: Route.ActionArgs) {
  const { actor, da, form, intent } = await requireChairForm(request, params.editionId);
  if (intent === "times") {
    const note = String(form.get("note") ?? "").trim();
    try {
      const edition = await da.editions.getById(actor, params.editionId);
      const result = await emailPresenterTimes(env, da, actor, edition, note || null);
      return { ok: result.summary };
    } catch (error) {
      return formError(error);
    }
  }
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
  const { edition, list, registered, unregistered, scheduled } = loaderData;
  const status = useActionStatus(useActionData<typeof action>());
  const busy = useNavigation().state === "submitting";
  const base = `/admin/editions/${edition.id}`;

  const columns: AdminListColumn<PresenterRow>[] = [
    {
      key: "name",
      header: "Presenter",
      sortable: true,
      cell: (row) => (
        <>
          {row.name}
          <span className="sub phone-sub">
            {row.code ? `${row.code}. ` : ""}
            {htmlToText(row.title) || "Untitled abstract"}
          </span>
        </>
      ),
    },
    {
      key: "title",
      header: "Abstract",
      sortable: true,
      drop: 1,
      cell: (row) => (
        <span className="clamp-2">
          {row.code ? <strong>{row.code} </strong> : null}
          <RichText as="span" html={row.title} fallback="Untitled abstract" />
        </span>
      ),
    },
    {
      key: "registration",
      header: "Registration",
      sortable: true,
      phone: "status",
      cell: (row) =>
        row.registered ? (
          <Pill tone="ok">
            <Link to={`${base}/registrations/${row.registrationId}`}>Registered</Link>
          </Pill>
        ) : (
          <Pill tone="warn">Not Registered</Pill>
        ),
    },
    {
      key: "email",
      header: "Reminder",
      drop: 2,
      cell: (row) => {
        if (row.emailed) {
          const when = formatDate(new Date(row.emailed.at), DATE_TIME);
          return row.emailed.outcome === "sent"
            ? `Emailed ${when}`
            : row.emailed.outcome === "failed"
              ? `Email failed ${when}`
              : `Not delivered, email is off (${when})`;
        }
        return !row.registered && !row.hasEmail ? "No email address on file" : "–";
      },
    },
  ];

  return (
    <AdminPage title="Presenters" edition={edition}>
      <FormStatus status={status} />
      <AdminList
        base={`${base}/presenters`}
        spec={spec}
        view={list}
        columns={columns}
        caption="Accepted abstracts and their presenters"
        noun="presenters"
        searchLabel="Search by Presenter, Title, or Code"
        rowName={(row) => row.name}
        empty={
          <Empty
            kind="nothing-yet"
            title="No abstract has been accepted yet."
            action={<ButtonLink to={`${base}/decisions`}>Record Decisions</ButtonLink>}
          />
        }
      />
      {list.all > 0 ? (
        <Text size="small" tone="muted">
          {registered} of {list.all} presenters have registered. A presenter counts as registered
          when an active registration, not refunded, has their email address or belongs to the same
          person.
        </Text>
      ) : null}
      {unregistered > 0 ? (
        <Disclosure
          summary={
            unregistered === 1
              ? "Email the Presenter Who Has Not Registered"
              : `Email the ${unregistered} Presenters Who Have Not Registered`
          }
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
              <ConfirmButton
                disabled={busy}
                className="cap-btn"
                data-variant="primary"
                data-size="sm"
                confirm={{
                  title: `Email ${unregistered === 1 ? "the presenter" : `${unregistered} presenters`}?`,
                  body: [
                    `${unregistered === 1 ? "The presenter has" : `All ${unregistered} presenters have`} not registered yet. Each gets your message with a link to register for ${edition.name}. Sent email cannot be recalled.`,
                  ],
                  action: unregistered === 1 ? "Send Email" : `Send ${unregistered} Emails`,
                }}
              >
                Send Email
              </ConfirmButton>
            </div>
          </Stack>
        </Disclosure>
      ) : null}
      {scheduled > 0 ? (
        <Disclosure summary="Email Presenters Their Times" size="sm" marker="triangle">
          <Stack as={Form} method="post" gap={3} noValidate>
            <input type="hidden" name="intent" value="times" />
            <Text size="small" tone="muted">
              Each presenter of the {scheduled === 1 ? "abstract" : `${scheduled} abstracts`} on the
              published program gets its day, time, session, and room, and a link to its page, which
              has an Add to Calendar button. Anyone emailed in the last 12 hours is skipped, and one
              click emails at most 40 people.
            </Text>
            <Field label="Note at the Top (Optional)">
              <textarea id="note" name="note" rows={3} maxLength={2000} className="cap-input" />
            </Field>
            <div>
              <ConfirmButton
                disabled={busy}
                className="cap-btn"
                data-variant="primary"
                data-size="sm"
                confirm={{
                  title: "Email presenters their times?",
                  body: [
                    `Each presenter on the ${edition.name} program gets their day, time, and room. Sent email cannot be recalled.`,
                  ],
                  action: "Send Emails",
                }}
              >
                Send Times
              </ConfirmButton>
            </div>
          </Stack>
        </Disclosure>
      ) : null}
    </AdminPage>
  );
}
