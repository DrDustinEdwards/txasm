import { Field } from "capsomer/react/field";
import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { MEETING_ZONE, MEETING_ZONE_NAME, joinMeta } from "~/lib/format";
import { Stack } from "capsomer/react/stack";
import { useState } from "react";
import { Form, useActionData } from "react-router";
import { Panel } from "capsomer/react/panel";
import { ButtonLink } from "capsomer/react/link";
import { Text } from "capsomer/react/text";
import { dateRange } from "~/lib/meeting-display";
import { EditionStatusPill } from "~/components/edition-status-pill";
import "~/styles/admin-pages.css";
import type { Route } from "./+types/admin.editions.$editionId";
import { AdminPage } from "~/components/admin-page";
import { pageTitle } from "~/lib/site-meta";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { requireArea, requireAreaEdition } from "~/lib/auth.server";
import { ValidationError, getDataAccess, type EditionPatch } from "~/lib/data-access";
import {
  EDITION_STATUSES,
  EDITION_STATUS_HELP,
  EDITION_STATUS_LABELS,
  EDITION_YEAR_MAX,
  EDITION_YEAR_MIN,
  PAYMENT_INSTRUCTIONS_MAX,
  SEASONS,
  SEASON_LABELS,
  meetingName,
  type EditionStatus,
  type Season,
} from "~/lib/vocab";
import { CharacterCount, Check, DateTimeField, TextField } from "capsomer/react/field";
import { LIST_NOTE_MAX } from "~/lib/data-access/edition-options";
import { useSending } from "~/components/intent-form";
import { readForm } from "@dustinedwards/site-runtime/body";
import { formError, FORM_LIMIT, parseDateTime } from "~/lib/form.server";
import { NativeSelect } from "capsomer/react/select-native";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Edit Meeting"));
}

export async function loader({ request, params }: Route.LoaderArgs) {
  const { edition, da } = await requireAreaEdition(request, "meetings", params.editionId);
  const { setting } = await da.registrationOwn.answersWindow(edition.id);
  return { edition, answersUntil: setting };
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
  const { actor } = await requireArea(request, "meetings");
  const form = await readForm(request, FORM_LIMIT);
  if (form.get("intent") === "rename") {
    try {
      const { env } = context.get(cloudflareContext);
      const season = String(form.get("season") ?? "") as Season;
      await getDataAccess(env).editions.rename(actor, params.editionId, {
        name: String(form.get("name") ?? ""),
        season,
        year: Number(form.get("year")),
      });
    } catch (error) {
      return formError(error);
    }
    return { ok: "Name saved." };
  }
  const status = String(form.get("status") ?? "");

  if (!EDITION_STATUSES.includes(status as EditionStatus)) {
    return { error: "Choose a valid status." };
  }

  try {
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
    const { env } = context.get(cloudflareContext);
    const da = getDataAccess(env);
    await da.editions.update(actor, params.editionId, patch);
    await da.registrationOwn.setEditsUntil(
      actor,
      params.editionId,
      parseDateTime(form.get("registrantEditsUntil")),
    );
    await da.editionOptions.save(actor, params.editionId, {
      hideAuthorsFromReviewers: form.get("hideAuthorsFromReviewers") !== null,
      listNote: String(form.get("listNote") ?? ""),
    });
  } catch (error) {
    return formError(error);
  }

  return { ok: "Meeting saved." };
}

export default function EditEdition({ loaderData }: Route.ComponentProps) {
  const { edition, answersUntil } = loaderData;
  const actionData = useActionData<typeof action>();
  const renaming = useSending("rename");
  const saving = useSending("save");
  const status = useActionStatus(actionData);
  const [stage, setStage] = useState(edition.status);
  const [instructions, setInstructions] = useState(edition.paymentInstructions ?? "");
  const [listNote, setListNote] = useState(edition.listNote ?? "");
  const when = dateRange(edition.meetingStartsAt, edition.meetingEndsAt);
  const where = [edition.venueName, edition.city].filter(Boolean).join(", ");

  return (
    <AdminPage
      title={edition.name}
      crumbs={[{ label: "Meetings", href: "/admin" }]}
      edition={edition}
      actions={<EditionStatusPill status={edition.status} />}
      narrow
    >
      <Text tone="muted">
        {joinMeta([`${edition.year} ${SEASON_LABELS[edition.season as Season]}`, when, where])}
      </Text>

      <FormStatus status={status} />

      <Panel title="Name and Web Address" level={2}>
        <Stack as={Form} method="post" noValidate>
          <input type="hidden" name="intent" value="rename" />
          <TextField
            id="name"
            name="name"
            label="Name"
            type="text"
            required
            defaultValue={edition.name}
            placeholder={meetingName(edition.season as Season, edition.year)}
          />
          <div className="cap-grid" data-cols="2">
            <Field label="Season">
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
          </div>
          <Text size="small" tone="muted">
            Changing season or year changes the address /meetings/{edition.slug}; old links stop
            working.
          </Text>
          <div>
            <button type="submit" disabled={renaming} className="cap-btn">
              Save name
            </button>
          </div>
        </Stack>
      </Panel>

      <Stack as={Form} method="post" noValidate>
        <input type="hidden" name="intent" value="save" />
        <Panel title="Stage and Place" level={2}>
          <Stack>
            <div className="cap-grid" data-cols="2">
              <Field label="Stage" help={EDITION_STATUS_HELP[stage]}>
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
              <TextField
                id="venueName"
                label="Venue"
                name="venueName"
                type="text"
                defaultValue={edition.venueName ?? ""}
                placeholder="University Conference Center"
              />
            </div>
            <Text size="small" tone="muted">
              Dates and times are {MEETING_ZONE_NAME}.
            </Text>
            <div className="cap-grid" data-cols="2">
              <DateTimeField
                timeZone={MEETING_ZONE}
                id="meetingStartsAt"
                name="meetingStartsAt"
                label="Starts"
                defaultDate={edition.meetingStartsAt}
              />
              <DateTimeField
                timeZone={MEETING_ZONE}
                id="meetingEndsAt"
                name="meetingEndsAt"
                label="Ends"
                defaultDate={edition.meetingEndsAt}
              />
            </div>
            <div className="cap-grid" data-cols="2">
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
            </div>
          </Stack>
        </Panel>

        <Panel title="Registration and Abstract Dates" level={2}>
          <Stack>
            <div className="cap-grid" data-cols="2">
              <DateTimeField
                timeZone={MEETING_ZONE}
                id="registrationOpensAt"
                name="registrationOpensAt"
                label="Registration opens"
                defaultDate={edition.registrationOpensAt}
              />
              <DateTimeField
                timeZone={MEETING_ZONE}
                id="registrationClosesAt"
                name="registrationClosesAt"
                label="Registration closes"
                defaultDate={edition.registrationClosesAt}
              />
              <DateTimeField
                timeZone={MEETING_ZONE}
                id="registrantEditsUntil"
                name="registrantEditsUntil"
                label="Registrants can change answers until"
                defaultDate={answersUntil}
              />
              <DateTimeField
                timeZone={MEETING_ZONE}
                id="submissionOpensAt"
                name="submissionOpensAt"
                label="Abstracts open"
                defaultDate={edition.submissionOpensAt}
              />
              <DateTimeField
                timeZone={MEETING_ZONE}
                id="submissionDeadline"
                name="submissionDeadline"
                label="Abstracts due"
                defaultDate={edition.submissionDeadline}
              />
              <DateTimeField
                timeZone={MEETING_ZONE}
                id="reviewDeadline"
                name="reviewDeadline"
                label="Reviews due"
                defaultDate={edition.reviewDeadline}
              />
              <DateTimeField
                timeZone={MEETING_ZONE}
                id="abstractsPublicAt"
                name="abstractsPublicAt"
                label="Abstracts public"
                defaultDate={edition.abstractsPublicAt}
              />
              <TextField
                id="abstractWordLimit"
                label="Abstract word limit"
                name="abstractWordLimit"
                type="number"
                min={1}
                defaultValue={edition.abstractWordLimit ?? ""}
                placeholder="Platform default"
              />
            </div>
          </Stack>
        </Panel>

        <Panel title="Payment Instructions" level={2}>
          <CharacterCount
            id="paymentInstructions"
            name="paymentInstructions"
            label="Payment instructions"
            help="Shown to registrants on the registration page and the invoice. The Pay button appears there when online payment is set up."
            rows={4}
            limit={PAYMENT_INSTRUCTIONS_MAX}
            value={instructions}
            onChange={(e) => setInstructions(e.target.value)}
          />
        </Panel>

        <Panel title="Reviews" level={2}>
          <Check
            id="hideAuthorsFromReviewers"
            name="hideAuthorsFromReviewers"
            defaultChecked={edition.hideAuthorsFromReviewers}
            label="Hide Author Names From Reviewers"
          />
        </Panel>

        <Panel title="Public Abstracts List" level={2}>
          <CharacterCount
            id="listNote"
            name="listNote"
            label="Note"
            help="Shown under the heading of this meeting's abstracts list."
            rows={2}
            limit={LIST_NOTE_MAX}
            value={listNote}
            onChange={(e) => setListNote(e.target.value)}
          />
        </Panel>

        <div className="cap-cluster">
          <button type="submit" disabled={saving} className="cap-btn" data-variant="primary">
            {saving ? "Saving..." : "Save changes"}
          </button>
          <ButtonLink to="/admin" variant="link">
            Cancel
          </ButtonLink>
        </div>
      </Stack>
    </AdminPage>
  );
}
