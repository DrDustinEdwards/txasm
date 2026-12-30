import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { readForm } from "@dustinedwards/site-runtime/body";
import { formatDate } from "capsomer/behavior/time";
import { Empty } from "capsomer/react/empty";
import { Field, TextField } from "capsomer/react/field";
import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { NativeSelect } from "capsomer/react/select-native";
import { Stack } from "capsomer/react/stack";
import { Text, Title } from "capsomer/react/text";
import { env } from "cloudflare:workers";
import { useEffect, useRef, useState } from "react";
import { useFetcher } from "react-router";
import type { Route } from "./+types/admin.editions.$editionId.registrations.email";
import { AdminPage } from "~/components/admin-page";
import { ConfirmButton } from "~/components/confirm-button";
import { FormErrors } from "~/components/form-errors";
import { FormSection } from "~/components/form-layout";
import { requireRegistrations, requireRegistrationsEdition } from "~/lib/auth.server";
import { FieldErrors, getDataAccess } from "~/lib/data-access";
import { errorFor, fieldErrorsOf } from "~/lib/field-errors";
import { DATE_TIME } from "~/lib/format";
import { FORM_LIMIT, formError } from "~/lib/form.server";
import { emailRegistered, registeredAddresses } from "~/lib/outreach.server";
import { addResults, NOTHING_SENT, outreachSummary } from "~/lib/outreach-summary";
import { pageTitle } from "~/lib/site-meta";
import "~/styles/admin-pages.css";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Email Everyone Registered"));
}

const SUBJECT_MAX = 150;
const MESSAGE_MAX = 4000;

export async function loader({ request, params }: Route.LoaderArgs) {
  const { actor, da, edition } = await requireRegistrationsEdition(request, params.editionId);
  const [addresses, before] = await Promise.all([
    registeredAddresses(da, actor, edition.id),
    da.emailLog.announcements(actor, edition.id),
  ]);
  return {
    edition,
    counts: { all: addresses.all.length, owing: addresses.owing.length },
    before,
  };
}

// One batch of the mailing. The page sends the same words again from `next` until everyone has been reached.
export async function action({ request, params }: Route.ActionArgs) {
  const { actor } = await requireRegistrations(request, params.editionId);
  const form = await readForm(request, FORM_LIMIT);
  const field = (name: string, max: number) =>
    String(form.get(name) ?? "")
      .trim()
      .slice(0, max);
  const words = {
    subject: field("subject", SUBJECT_MAX),
    message: field("message", MESSAGE_MAX),
    to: form.get("to") === "owing" ? ("owing" as const) : ("all" as const),
  };
  try {
    const errors = [
      ...(words.subject ? [] : [{ id: "subject", text: "Write a subject." }]),
      ...(words.message ? [] : [{ id: "message", text: "Write a message." }]),
    ];
    if (errors.length > 0) throw new FieldErrors(errors);
    const sent = await emailRegistered(env, getDataAccess(env), actor, params.editionId, {
      ...words,
      after: field("after", 320),
    });
    return { ...sent, words };
  } catch (error) {
    return formError(error);
  }
}

export default function EmailRegistered({ loaderData }: Route.ComponentProps) {
  const { edition, counts, before } = loaderData;
  const fetcher = useFetcher<typeof action>();
  const answer = fetcher.data;
  const errors = fieldErrorsOf(answer);
  const [to, setTo] = useState<"all" | "owing">("all");
  const [tally, setTally] = useState(NOTHING_SENT);
  // A finished mailing starts the form again, so a second click cannot send the same words.
  const [round, setRound] = useState(0);
  const [taken, setTaken] = useState(answer);
  if (fetcher.state === "idle" && answer !== taken) {
    setTaken(answer);
    if (answer && "batch" in answer) {
      setTally(addResults(tally, answer.batch));
      if (!answer.next) {
        setRound(round + 1);
        setTo("all");
      }
    }
  }

  // The next batch goes once this one is answered; `asked` keeps a second render from sending it twice.
  const asked = useRef<unknown>(null);
  useEffect(() => {
    if (fetcher.state !== "idle" || !answer || !("next" in answer) || !answer.next) return;
    if (asked.current === answer) return;
    asked.current = answer;
    void fetcher.submit({ ...answer.words, after: answer.next }, { method: "post" });
  }, [fetcher, answer]);

  const more = answer && "next" in answer && answer.next !== null;
  const sending = fetcher.state !== "idle" || more;
  const reached = tally.sent + tally.notSent + tally.failed + tally.skipped;
  const status = useActionStatus(
    !answer || sending ? undefined : "batch" in answer ? { ok: outreachSummary(tally) } : answer,
  );
  const people = counts[to];
  const base = `/admin/editions/${edition.id}/registrations`;
  return (
    <AdminPage
      title="Email Everyone Registered"
      edition={edition}
      parent={{ label: "Registrations", href: base }}
    >
      <FormStatus status={status} />
      {counts.all === 0 ? (
        <Empty kind="nothing-yet" title="Nobody has registered yet." />
      ) : (
        <fetcher.Form
          key={round}
          method="post"
          noValidate
          className="form-column"
          onSubmit={() => setTally(NOTHING_SENT)}
        >
          <FormErrors errors={errors} post={answer} />
          <FormSection>
            <Field label="Send To" id="to">
              <NativeSelect
                id="to"
                name="to"
                value={to}
                // Not while a send is under way: its later batches go to the people it started with.
                onChange={(e) => {
                  if (!sending) setTo(e.currentTarget.value === "owing" ? "owing" : "all");
                }}
                options={[
                  { value: "all", label: `Everyone Registered (${counts.all})` },
                  { value: "owing", label: `Balance Due (${counts.owing})` },
                ]}
              />
            </Field>
            <TextField
              id="subject"
              name="subject"
              label="Subject"
              required
              maxLength={SUBJECT_MAX}
              error={errorFor(errors, "subject")}
            />
            <Field
              id="message"
              label="Message"
              required
              error={errorFor(errors, "message")}
              help={`A link to the ${edition.name} page is added under your message.`}
            >
              <textarea
                id="message"
                name="message"
                rows={10}
                maxLength={MESSAGE_MAX}
                required
                className="cap-input"
              />
            </Field>
          </FormSection>
          <div className="form-bar">
            <ConfirmButton
              disabled={sending || people === 0}
              className="cap-btn"
              data-variant="primary"
              confirm={{
                title: `Email ${people === 1 ? "1 person" : `${people} people`}?`,
                body: ["Sent email cannot be recalled."],
                action: people === 1 ? "Send Email" : `Send ${people} Emails`,
              }}
            >
              {sending ? "Sending..." : "Send Email"}
            </ConfirmButton>
            {sending ? (
              <Text as="span" size="small" role="status">
                {reached} of {people} done. Keep this page open.
              </Text>
            ) : null}
          </div>
        </fetcher.Form>
      )}
      {before.length > 0 ? (
        <Stack as="section" gap={3} aria-labelledby="sent-before">
          <Title as="h2" size={4} id="sent-before">
            Sent Before
          </Title>
          <ul className="divided">
            {before.map((mail) => (
              <li key={mail.subject} className="row-pad">
                {mail.subject}
                <Text size="small" tone="muted">
                  {formatDate(new Date(mail.at), DATE_TIME)}, {mail.sent}{" "}
                  {mail.sent === 1 ? "person" : "people"}
                </Text>
              </li>
            ))}
          </ul>
        </Stack>
      ) : null}
    </AdminPage>
  );
}
