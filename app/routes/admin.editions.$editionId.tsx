import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { MEETING_ZONE } from "~/lib/format";
import { Stack } from "capsomer/react/stack";
import { Form, redirect, useActionData, useNavigation } from "react-router";
import { Panel } from "capsomer/react/panel";
import { Link } from "capsomer/react/link";
import type { Route } from "./+types/admin.editions.$editionId";
import { pageTitle } from "~/lib/site-meta";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { requireAdmin } from "~/lib/auth.server";
import { ValidationError, getDataAccess, type EditionPatch } from "~/lib/data-access";
import {
  EDITION_STATUSES,
  EDITION_STATUS_LABELS,
  SEASON_LABELS,
  type EditionStatus,
  type Season,
} from "~/lib/vocab";
import { DateTimeField, TextField } from "capsomer/react/field";
import { readForm } from "@dustinedwards/site-runtime/body";
import { formError, FORM_LIMIT, parseDateTime } from "~/lib/form.server";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Edit meeting"));
}

export async function loader({ request, context, params }: Route.LoaderArgs) {
  const { actor } = await requireAdmin(request);
  const { env } = context.get(cloudflareContext);
  const edition = await getDataAccess(env).editions.getById(actor, params.editionId);
  return { edition };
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
  const { actor } = await requireAdmin(request);
  const form = await readForm(request, FORM_LIMIT);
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
      abstractWordLimit: parseWordLimit(form.get("abstractWordLimit")),
      meetingStartsAt: parseDateTime(form.get("meetingStartsAt")),
      meetingEndsAt: parseDateTime(form.get("meetingEndsAt")),
      venueName: String(form.get("venueName") ?? ""),
      venueAddress: String(form.get("venueAddress") ?? ""),
      city: String(form.get("city") ?? ""),
    };
    const { env } = context.get(cloudflareContext);
    await getDataAccess(env).editions.update(actor, params.editionId, patch);
  } catch (error) {
    return formError(error);
  }

  return redirect("/admin");
}

export default function EditEdition({ loaderData }: Route.ComponentProps) {
  const { edition } = loaderData;
  const actionData = useActionData<typeof action>();
  const navigation = useNavigation();
  const submitting = navigation.state === "submitting";
  const status = useActionStatus(actionData);

  return (
    <div className="form-page cap-stack" data-gap="6">
      <Stack gap={3}>
        <h1 className="page-title">{edition.name}</h1>
        <p>
          {SEASON_LABELS[edition.season as Season]} {edition.year}.{" "}
          <Link to={`/admin/editions/${edition.id}/categories`} className="strong">
            Registration fees
          </Link>{" "}
          <span aria-hidden="true">|</span>{" "}
          <Link to={`/admin/editions/${edition.id}/registrations`} className="strong">
            Registrations
          </Link>{" "}
          <span aria-hidden="true">|</span>{" "}
          <Link to={`/admin/editions/${edition.id}/abstract-categories`} className="strong">
            Abstract categories
          </Link>{" "}
          <span aria-hidden="true">|</span>{" "}
          <Link to={`/admin/editions/${edition.id}/roles`} className="strong">
            Chairs, reviewers and judges
          </Link>{" "}
          <span aria-hidden="true">|</span>{" "}
          <Link to={`/admin/editions/${edition.id}/people`} className="strong">
            Who served
          </Link>{" "}
          <span aria-hidden="true">|</span>{" "}
          <Link to={`/admin/editions/${edition.id}/review`} className="strong">
            Assign reviewers
          </Link>{" "}
          <span aria-hidden="true">|</span>{" "}
          <Link to={`/admin/editions/${edition.id}/decisions`} className="strong">
            Decisions
          </Link>{" "}
          <span aria-hidden="true">|</span>{" "}
          <Link to={`/admin/editions/${edition.id}/judging`} className="strong">
            Student award judging
          </Link>{" "}
          <span aria-hidden="true">|</span>{" "}
          <Link to={`/admin/editions/${edition.id}/book`} className="strong">
            Abstract book
          </Link>{" "}
          <span aria-hidden="true">|</span>{" "}
          <Link to={`/admin/editions/${edition.id}/program`} className="strong">
            Program
          </Link>{" "}
          <span aria-hidden="true">|</span>{" "}
          <Link to={`/admin/editions/${edition.id}/speakers`} className="strong">
            Invited speakers
          </Link>{" "}
          <span aria-hidden="true">|</span>{" "}
          <Link to={`/admin/editions/${edition.id}/sponsors`} className="strong">
            Sponsors
          </Link>
        </p>
      </Stack>

      <FormStatus status={status} />

      <Stack as={Form} method="post" noValidate>
        <Stack gap={2}>
          <label htmlFor="status" className="cap-field-label">
            Status
          </label>
          <select id="status" name="status" defaultValue={edition.status} className="cap-select">
            {EDITION_STATUSES.map((status) => (
              <option key={status} value={status}>
                {EDITION_STATUS_LABELS[status]}
              </option>
            ))}
          </select>
        </Stack>

        <Panel title="Meeting dates and venue">
          <Stack>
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
            <TextField
              id="venueName"
              label="Venue"
              name="venueName"
              type="text"
              defaultValue={edition.venueName ?? ""}
              placeholder="University Conference Center"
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
          </Stack>
        </Panel>

        <Panel title="Registration window">
          <Stack>
            <DateTimeField
              timeZone={MEETING_ZONE}
              id="registrationOpensAt"
              name="registrationOpensAt"
              label="Opens"
              defaultDate={edition.registrationOpensAt}
            />
            <DateTimeField
              timeZone={MEETING_ZONE}
              id="registrationClosesAt"
              name="registrationClosesAt"
              label="Deadline"
              defaultDate={edition.registrationClosesAt}
            />
          </Stack>
        </Panel>

        <Panel title="Submission window">
          <Stack>
            <DateTimeField
              timeZone={MEETING_ZONE}
              id="submissionOpensAt"
              name="submissionOpensAt"
              label="Opens"
              defaultDate={edition.submissionOpensAt}
            />
            <DateTimeField
              timeZone={MEETING_ZONE}
              id="submissionDeadline"
              name="submissionDeadline"
              label="Deadline"
              defaultDate={edition.submissionDeadline}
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
            <DateTimeField
              timeZone={MEETING_ZONE}
              id="reviewDeadline"
              name="reviewDeadline"
              label="Review deadline"
              defaultDate={edition.reviewDeadline}
            />
          </Stack>
        </Panel>

        <div className="cap-cluster">
          <button type="submit" disabled={submitting} className="cap-btn" data-variant="primary">
            {submitting ? "Saving..." : "Save changes"}
          </button>
          <Link to="/admin" className="small strong cap-muted">
            Cancel
          </Link>
        </div>
      </Stack>
    </div>
  );
}
