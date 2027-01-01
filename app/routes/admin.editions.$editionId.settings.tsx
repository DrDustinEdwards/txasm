import { Field } from "capsomer/react/field";
import { AdminForm } from "~/components/admin-form";
import { FieldPair, FormSection, SectionedPage } from "~/components/form-layout";
import { fieldErrorsOf } from "~/lib/field-errors";
import { requireFields } from "~/lib/admin-form.server";
import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { MEETING_ZONE, MEETING_ZONE_NAME } from "~/lib/format";
import { useState } from "react";
import { useActionData } from "react-router";
import { Text } from "capsomer/react/text";
import "~/styles/admin-pages.css";
import { TestMeetingPanel } from "~/components/test-meeting-panel";
import { testLinkPath } from "~/lib/test-meeting-access";
import { testMeetingAction } from "~/lib/test-meeting-actions.server";
import type { Route } from "./+types/admin.editions.$editionId.settings";
import { AdminPage } from "~/components/admin-page";
import { pageTitle } from "~/lib/site-meta";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { requireArea, requireAreaEdition } from "~/lib/auth.server";
import {
  ValidationError,
  getDataAccess,
  isAdmin,
  isChair,
  type EditionPatch,
} from "~/lib/data-access";
import {
  EDITION_STATUSES,
  EDITION_STATUS_HELP,
  EDITION_STATUS_LABELS,
  EDITION_YEAR_MAX,
  EDITION_YEAR_MIN,
  PAYMENT_INSTRUCTIONS_MAX,
  SEASONS,
  SEASON_LABELS,
  type EditionStatus,
  type Season,
  WORD_LIMIT_MAX,
} from "~/lib/vocab";
import { CharacterCount, Check, DateTimeField, TextField } from "capsomer/react/field";
import { checkedListNote, LIST_NOTE_MAX } from "~/lib/data-access/edition-options";
import { readForm } from "@dustinedwards/site-runtime/body";
import { formError, FORM_LIMIT, parseDateTime } from "~/lib/form.server";
import { NativeSelect } from "capsomer/react/select-native";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Settings"));
}

export async function loader({ request, params }: Route.LoaderArgs) {
  const { actor, edition, da } = await requireAreaEdition(request, "meetings", params.editionId);
  const { setting } = await da.registrationOwn.answersWindow(edition.id);
  // The Test Meeting section is the admins'; a test meeting's chair sees its link, to invite testers (docs/test-meeting.md).
  const admin = isAdmin(actor);
  const token =
    edition.isTest && isChair(actor, edition.id)
      ? await da.testMeetings.tokenFor(actor, edition.id)
      : null;
  return {
    edition,
    answersUntil: setting,
    testMeeting:
      admin || token
        ? {
            admin,
            counts: await da.testMeetings.counts(edition.id),
            link: token
              ? `${new URL(request.url).origin}${testLinkPath(edition.slug, token)}`
              : null,
          }
        : null,
  };
}

// An empty field uses the platform default word limit (null); anything else must be a whole number.
function parseWordLimit(value: FormDataEntryValue | null): number | null {
  const raw = String(value ?? "").trim();
  if (!raw) return null;
  const n = Number(raw);
  if (!Number.isInteger(n)) throw new ValidationError("The word limit must be a whole number.");
  return n;
}

export async function action({ request, context, params }: Route.ActionArgs) {
  const { actor } = await requireArea(request, "meetings", params.editionId);
  const form = await readForm(request, FORM_LIMIT);
  const intent = String(form.get("intent") ?? "");
  if (intent.startsWith("test-"))
    return testMeetingAction(actor, params.editionId, intent, context);
  const status = String(form.get("status") ?? "");

  if (!EDITION_STATUSES.includes(status as EditionStatus)) {
    return { error: "Choose a valid status." };
  }

  const { env } = context.get(cloudflareContext);
  const da = getDataAccess(env);
  try {
    requireFields(form, { name: "the meeting's name", year: "the year" });
    const patch: EditionPatch = {
      status: status as EditionStatus,
      registrationOpensAt: parseDateTime(form.get("registrationOpensAt")),
      registrationClosesAt: parseDateTime(form.get("registrationClosesAt")),
      submissionOpensAt: parseDateTime(form.get("submissionOpensAt")),
      submissionDeadline: parseDateTime(form.get("submissionDeadline")),
      reviewDeadline: parseDateTime(form.get("reviewDeadline")),
      abstractsPublicAt: parseDateTime(form.get("abstractsPublicAt")),
      abstractWordLimit: parseWordLimit(form.get("abstractWordLimit")),
      meetingStartsAt: parseDateTime(form.get("meetingStartsAt")),
      meetingEndsAt: parseDateTime(form.get("meetingEndsAt")),
      venueName: String(form.get("venueName") ?? ""),
      venueAddress: String(form.get("venueAddress") ?? ""),
      city: String(form.get("city") ?? ""),
      paymentInstructions: String(form.get("paymentInstructions") ?? ""),
    };
    // Read before the first write, so a refusal of either leaves nothing half saved.
    const editsUntil = parseDateTime(form.get("registrantEditsUntil"));
    const listNote = checkedListNote(String(form.get("listNote") ?? ""));
    await da.editions.update(actor, params.editionId, patch);
    await da.registrationOwn.setEditsUntil(actor, params.editionId, editsUntil);
    await da.editionOptions.save(actor, params.editionId, {
      hideAuthorsFromReviewers: form.get("hideAuthorsFromReviewers") !== null,
      listNote,
    });
  } catch (error) {
    return formError(error);
  }

  // The name, season and year are saved by the same button. A new season or year also moves the meeting's web address,
  // which is why the page says so beside them. The rest is saved first: a
  // clash with another meeting then costs only the name, and the message says so.
  try {
    const current = await da.editions.getById(actor, params.editionId);
    const season = String(form.get("season") ?? "") as Season;
    const year = Number(form.get("year"));
    const name = String(form.get("name") ?? "");
    if (name !== current.name || season !== current.season || year !== current.year) {
      await da.editions.rename(actor, params.editionId, { name, season, year });
    }
  } catch (error) {
    const failed = formError(error);
    return "error" in failed
      ? { error: `The other changes are saved, but the name was not: ${failed.error}` }
      : failed;
  }

  return { ok: "Settings saved." };
}

const SECTIONS = [
  { id: "meeting", label: "Meeting" },
  { id: "place", label: "Dates and Place" },
  { id: "registration", label: "Registration" },
  { id: "abstracts", label: "Abstracts and Reviews" },
] as const;

export default function EditEdition({ loaderData }: Route.ComponentProps) {
  const { edition, answersUntil, testMeeting } = loaderData;
  const actionData = useActionData<typeof action>();
  const status = useActionStatus(actionData);
  const [stage, setStage] = useState(edition.status);
  const [instructions, setInstructions] = useState(edition.paymentInstructions ?? "");
  const [listNote, setListNote] = useState(edition.listNote ?? "");
  const zone = `Times are ${MEETING_ZONE_NAME}.`;
  const date = (id: string, label: string, value: Date | null, help?: string) => (
    <DateTimeField
      timeZone={MEETING_ZONE}
      id={id}
      name={id}
      label={label}
      help={help}
      defaultDate={value}
    />
  );

  return (
    <AdminPage title="Settings" edition={edition}>
      <FormStatus status={status} />

      {testMeeting ? (
        <TestMeetingPanel
          isTest={edition.isTest}
          admin={testMeeting.admin}
          link={testMeeting.link}
          counts={testMeeting.counts}
        />
      ) : null}

      <SectionedPage sections={SECTIONS}>
        <AdminForm
          intent="save"
          // A test meeting keeps its season and year (data-access/editions.ts rename).
          fields={
            edition.isTest ? { season: edition.season, year: String(edition.year) } : undefined
          }
          submit="Save Settings"
          busy="Saving..."
          cancelTo={`/admin/editions/${edition.id}`}
          errors={fieldErrorsOf(actionData)}
          post={actionData}
          sticky
        >
          <FormSection title="Meeting" id="meeting">
            <TextField
              id="name"
              name="name"
              label="Name"
              type="text"
              required
              defaultValue={edition.name}
            />
            {edition.isTest ? null : (
              <>
                <FieldPair>
                  <Field label="Season" id="season">
                    <NativeSelect
                      id="season"
                      name="season"
                      defaultValue={edition.season}
                      options={SEASONS.map((value) => ({ value, label: SEASON_LABELS[value] }))}
                    />
                  </Field>
                  <TextField
                    id="year"
                    name="year"
                    label="Year"
                    type="number"
                    inputMode="numeric"
                    min={EDITION_YEAR_MIN}
                    max={EDITION_YEAR_MAX}
                    required
                    defaultValue={edition.year}
                  />
                </FieldPair>
                <Text size="small" tone="muted">
                  Changing the season or year changes the web address /meetings/{edition.slug}; old
                  links stop working.
                </Text>
              </>
            )}
            <Field label="Stage" id="status" help={EDITION_STATUS_HELP[stage]}>
              <NativeSelect
                id="status"
                name="status"
                value={stage}
                onChange={(e) => setStage(e.target.value as EditionStatus)}
                options={EDITION_STATUSES.map((status) => ({
                  value: status,
                  label: EDITION_STATUS_LABELS[status],
                }))}
              />
            </Field>
          </FormSection>

          <FormSection title="Dates and Place" id="place" help={zone}>
            <FieldPair>
              {date("meetingStartsAt", "Starts", edition.meetingStartsAt)}
              {date("meetingEndsAt", "Ends", edition.meetingEndsAt)}
            </FieldPair>
            <TextField
              id="venueName"
              label="Venue"
              name="venueName"
              type="text"
              defaultValue={edition.venueName ?? ""}
            />
            <TextField
              id="venueAddress"
              label="Address"
              name="venueAddress"
              type="text"
              defaultValue={edition.venueAddress ?? ""}
            />
            <TextField
              id="city"
              label="City"
              name="city"
              type="text"
              defaultValue={edition.city ?? ""}
            />
          </FormSection>

          <FormSection title="Registration" id="registration" help={zone}>
            <FieldPair>
              {date("registrationOpensAt", "Registration Opens", edition.registrationOpensAt)}
              {date("registrationClosesAt", "Registration Closes", edition.registrationClosesAt)}
            </FieldPair>
            {date(
              "registrantEditsUntil",
              "Registrants Can Change Answers Until",
              answersUntil,
              "After this time registrants can no longer edit their answers.",
            )}
            <CharacterCount
              id="paymentInstructions"
              name="paymentInstructions"
              label="Payment Instructions"
              help="Shown to registrants on the registration page and the invoice. The Pay button appears there when online payment is set up."
              rows={4}
              limit={PAYMENT_INSTRUCTIONS_MAX}
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
            />
          </FormSection>

          <FormSection title="Abstracts and Reviews" id="abstracts" help={zone}>
            <FieldPair>
              {date("submissionOpensAt", "Abstracts Open", edition.submissionOpensAt)}
              {date("submissionDeadline", "Abstracts Due", edition.submissionDeadline)}
            </FieldPair>
            <TextField
              id="abstractWordLimit"
              label="Abstract Word Limit"
              name="abstractWordLimit"
              type="number"
              min={1}
              max={WORD_LIMIT_MAX}
              defaultValue={edition.abstractWordLimit ?? ""}
              help="Leave blank to use the limit set in Site Settings."
            />
            {date("reviewDeadline", "Reviews Due", edition.reviewDeadline)}
            <Check
              id="hideAuthorsFromReviewers"
              name="hideAuthorsFromReviewers"
              defaultChecked={edition.hideAuthorsFromReviewers}
              label="Hide Author Names From Reviewers"
            />
            {date("abstractsPublicAt", "Abstracts Public", edition.abstractsPublicAt)}
            <CharacterCount
              id="listNote"
              name="listNote"
              label="Note on the Public Abstracts List"
              help="Shown under the heading of this meeting's abstracts list."
              rows={2}
              limit={LIST_NOTE_MAX}
              value={listNote}
              onChange={(e) => setListNote(e.target.value)}
            />
          </FormSection>
        </AdminForm>
      </SectionedPage>
    </AdminPage>
  );
}
