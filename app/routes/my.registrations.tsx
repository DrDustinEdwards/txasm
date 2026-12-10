import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { Stack } from "capsomer/react/stack";
import { Text, Title } from "capsomer/react/text";
import { data, useActionData } from "react-router";
import { readForm } from "@dustinedwards/site-runtime/body";
import { formError, FORM_LIMIT } from "~/lib/form.server";
import { formatDeadline } from "~/lib/format";
import { EditDisclosure } from "~/components/hidden-subject";
import { RegistrationAnswersForm, type AnswersRow } from "~/components/registration-answers-form";
import { Empty } from "capsomer/react/empty";
import { ButtonLink, Link } from "capsomer/react/link";
import { Pill } from "capsomer/react/status";
import type { Route } from "./+types/my.registrations";
import { pageTitle } from "~/lib/site-meta";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { requireActor } from "~/lib/auth.server";
import { MyPagesNav } from "~/components/member-parts";
import { getDataAccess } from "~/lib/data-access";
import { checkInQr } from "~/lib/check-in-qr.server";
import { PAYMENT_STATUS_LABELS } from "~/lib/vocab";
import { receiptKind } from "~/lib/receipt-html";
import { RegistrationTickets } from "~/components/check-in-ticket";
import { CERTIFICATE_KIND_NAMES } from "~/lib/data-access/certificates";
import "~/styles/member.css";

export const handle = { hydrate: true };

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "My Registrations"));
}

type Ticket = ReturnType<typeof checkInQr>;

export async function loader({ request, context }: Route.LoaderArgs) {
  const { actor } = await requireActor(request);
  const { env } = context.get(cloudflareContext);
  const da = getDataAccess(env);
  const [made, forMe, certificates, handed] = await Promise.all([
    da.checkIn.mine(actor),
    da.checkIn.forMe(actor),
    da.certificates.mine(actor),
    da.registrationOwn.handedOver(actor),
  ]);
  const rows = [...made.map((row) => ({ ...row, registrantName: null })), ...forMe];
  const forMeIds = new Set(forMe.map((row) => row.id));
  // A certificate of attendance, once the chair released them, for each registration checked in at the meeting.
  const attended = new Set(
    certificates.filter((cert) => cert.kind === "attendance").map((cert) => cert.key),
  );
  const editionIds = [...new Set(rows.map((row) => row.editionId))];
  const windows = new Map(
    await Promise.all(
      editionIds.map(
        async (editionId) =>
          [editionId, await da.registrationOwn.answersWindow(editionId)] as const,
      ),
    ),
  );
  const meetings = new Map<
    string,
    { name: string; slug: string; until: Date | null; rows: MyRegistration[] }
  >();
  for (const row of rows) {
    if (!row.edition) continue;
    const win = windows.get(row.editionId);
    const group = meetings.get(row.editionId) ?? {
      name: row.edition.name,
      slug: row.edition.slug,
      until: win?.open ? win.until : null,
      rows: [],
    };
    group.rows.push({
      id: row.id,
      name: `${row.firstName} ${row.lastName}`,
      paid: PAYMENT_STATUS_LABELS[row.paymentStatus],
      document: ["invoice", "balance"].includes(receiptKind(row)) ? "Invoice" : "Receipt",
      forMe: forMeIds.has(row.id),
      registeredBy: row.registrantName,
      changeable: !forMeIds.has(row.id) && win?.registration === "open",
      certificate: attended.has(row.id),
      ticket: checkInQr(env.BETTER_AUTH_URL, row.editionId, row.checkInCode),
      editable: Boolean(win?.open),
      institution: row.institution,
      badgeName: row.badgeName,
      dietary: row.dietary,
      accessNeeds: row.accessNeeds,
      emergencyContact: row.emergencyContact,
      photoOk: row.photoOk,
    });
    meetings.set(row.editionId, group);
  }
  return {
    meetings: [...meetings.entries()].map(([id, group]) => ({ id, ...group })),
    handed: handed.map((row) => ({
      id: row.id,
      meeting: row.edition?.name ?? "A meeting",
      paid: PAYMENT_STATUS_LABELS[row.paymentStatus],
    })),
  };
}

interface MyRegistration extends AnswersRow {
  name: string;
  paid: string;
  document: "Invoice" | "Receipt";
  certificate: boolean;
  ticket: Ticket;
  editable: boolean;
  /** Another account made it for this person's address: read-only but for their own answers, and no receipt. */
  forMe: boolean;
  registeredBy: string | null;
  /** Registration is open and this account made it: it may change the type, add-ons or the person. */
  changeable: boolean;
}

export async function action({ request, context }: Route.ActionArgs) {
  const { actor } = await requireActor(request);
  const { env } = context.get(cloudflareContext);
  const form = await readForm(request, FORM_LIMIT);
  if (String(form.get("intent") ?? "") !== "answers") {
    return data({ error: "Unknown action." }, { status: 400 });
  }
  const text = (name: string) => String(form.get(name) ?? "");
  try {
    await getDataAccess(env).registrationOwn.updateAnswers(actor, text("registrationId"), {
      institution: text("institution"),
      badgeName: text("badgeName"),
      dietary: text("dietary"),
      accessNeeds: text("accessNeeds"),
      emergencyContact: text("emergencyContact"),
      photoOk: form.get("photoOk") === "on",
    });
    return { ok: "Your answers are saved." };
  } catch (error) {
    return formError(error);
  }
}

export default function MyRegistrations({ loaderData }: Route.ComponentProps) {
  const { meetings, handed } = loaderData;
  const actionData = useActionData<typeof action>();
  const status = useActionStatus(actionData);
  return (
    <div className="member-page">
      <div className="member-head">
        <Title as="h1" size={2}>
          My Registrations
        </Title>
        <MyPagesNav current="/my/registrations" />
      </div>
      <FormStatus status={status} />
      {meetings.length === 0 && handed.length === 0 ? (
        <Empty kind="nothing-yet" title="You have not registered for a meeting yet." />
      ) : (
        meetings.map((meeting) => (
          <section key={meeting.id} aria-labelledby={`m-${meeting.id}`} className="member-section">
            <header>
              <Title as="h2" size={4} id={`m-${meeting.id}`}>
                {meeting.name}
              </Title>
              <Link to={`/meetings/${meeting.slug}/register`} data-no-prefetch>
                Registration and payment
              </Link>
              {meeting.until ? (
                <Text size="small" tone="muted">
                  Answers can be changed until {formatDeadline(meeting.until)}.
                </Text>
              ) : null}
            </header>
            <ul className="member-rows">
              {meeting.rows.map((row) => (
                <li key={row.id}>
                  <Stack gap={3}>
                    <span className="cap-cluster">
                      <strong>{row.name}</strong>
                      <Pill>{row.paid}</Pill>
                      {row.forMe ? null : (
                        <a href={`/registrations/${row.id}/receipt`}>
                          {row.document}
                          <span className="cap-sr-only"> for {row.name}</span>
                        </a>
                      )}
                      {row.certificate ? (
                        <a href={`/certificates/${meeting.id}/attendance?key=${row.id}`}>
                          {CERTIFICATE_KIND_NAMES.attendance}
                          <span className="cap-sr-only"> for {row.name}</span>
                        </a>
                      ) : null}
                    </span>
                    {row.forMe ? (
                      <Text size="small" tone="muted">
                        Registered for you by {row.registeredBy ?? "another account"}. They pay for
                        it and can change or cancel it.
                      </Text>
                    ) : null}
                    <RegistrationTickets
                      rows={[{ id: row.id, name: row.name, ticket: row.ticket }]}
                    />
                    {row.changeable ? (
                      <ButtonLink to={`/my/registrations/${row.id}/change`} size="sm">
                        Change Registration
                        <span className="cap-sr-only"> for {row.name}</span>
                      </ButtonLink>
                    ) : null}
                    {row.editable ? (
                      <EditDisclosure label="Change answers" subject={row.name}>
                        <RegistrationAnswersForm row={row} />
                      </EditDisclosure>
                    ) : null}
                  </Stack>
                </li>
              ))}
            </ul>
          </section>
        ))
      )}
      {handed.length > 0 ? (
        <section aria-labelledby="handed-over" className="member-section">
          <Title as="h2" size={4} id="handed-over">
            Handed Over
          </Title>
          <Text size="small" tone="muted">
            You handed these to the person they are for. They manage them now. You keep the receipt
            for what you paid.
          </Text>
          <ul className="member-rows">
            {handed.map((row) => (
              <li key={row.id}>
                <span className="cap-cluster">
                  <strong>{row.meeting}</strong>
                  <Pill>{row.paid}</Pill>
                  <a href={`/registrations/${row.id}/receipt`}>Receipt</a>
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
