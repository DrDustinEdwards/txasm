import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { Stack } from "capsomer/react/stack";
import { TextField } from "capsomer/react/field";
import { Form, redirect, useActionData, useNavigation } from "react-router";
import { ButtonLink } from "capsomer/react/link";
import { Text } from "capsomer/react/text";
import type { Route } from "./+types/admin.editions.new";
import { pageTitle } from "~/lib/site-meta";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { requireAdmin } from "~/lib/auth.server";
import { getDataAccess } from "~/lib/data-access";
import {
  EDITION_STATUSES,
  EDITION_STATUS_LABELS,
  SEASONS,
  SEASON_LABELS,
  type EditionStatus,
  type Season,
} from "~/lib/vocab";
import { readForm } from "@dustinedwards/site-runtime/body";
import { formError, FORM_LIMIT } from "~/lib/form.server";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "New meeting"));
}

export async function loader({ request }: Route.LoaderArgs) {
  await requireAdmin(request);
  return null;
}

export async function action({ request, context }: Route.ActionArgs) {
  const { actor } = await requireAdmin(request);

  const form = await readForm(request, FORM_LIMIT);
  const name = String(form.get("name") ?? "").trim();
  const season = String(form.get("season") ?? "");
  const yearRaw = String(form.get("year") ?? "").trim();
  const status = String(form.get("status") ?? "draft");

  const year = Number(yearRaw);

  if (!name) return { error: "Name is required." };
  if (!(SEASONS as readonly string[]).includes(season)) {
    return { error: "Season must be spring or fall." };
  }
  if (!yearRaw || !Number.isInteger(year) || year < 2000 || year > 2100) {
    return { error: "Enter a four digit year between 2000 and 2100." };
  }
  if (!EDITION_STATUSES.includes(status as EditionStatus)) {
    return { error: "Choose a valid status." };
  }

  const { env } = context.get(cloudflareContext);
  try {
    const created = await getDataAccess(env).editions.create(actor, {
      name,
      season: season as Season,
      year,
      status: status as EditionStatus,
    });
    return redirect(`/admin/editions/${created.id}`);
  } catch (error) {
    return formError(error);
  }
}

export default function NewEdition() {
  const actionData = useActionData<typeof action>();
  const navigation = useNavigation();
  const submitting = navigation.state === "submitting";
  const status = useActionStatus(actionData);

  return (
    <div className="form-page cap-stack" data-gap="6">
      <Stack gap={3}>
        <h1 className="page-title">New meeting</h1>
        <Text tone="muted">
          Give it a name, season and year. Dates, fees, categories and the people who help come
          after, on the meeting's own page. A season and year can be used only once.
        </Text>
      </Stack>

      <FormStatus status={status} />

      <Stack as={Form} method="post" noValidate>
        <TextField
          id="name"
          label="Name"
          name="name"
          type="text"
          required
          placeholder="Spring 2027 Meeting"
        />

        <div className="cap-grid" data-cols="3">
          <Stack gap={2}>
            <label htmlFor="season" className="cap-field-label">
              Season
            </label>
            <select id="season" name="season" defaultValue="spring" className="cap-select">
              {SEASONS.map((season) => (
                <option key={season} value={season}>
                  {SEASON_LABELS[season]}
                </option>
              ))}
            </select>
          </Stack>
          <TextField
            id="year"
            label="Year"
            name="year"
            type="number"
            inputMode="numeric"
            min={2000}
            max={2100}
            required
            placeholder="2027"
          />
          <Stack gap={2}>
            <label htmlFor="status" className="cap-field-label">
              Stage
            </label>
            <select id="status" name="status" defaultValue="draft" className="cap-select">
              {EDITION_STATUSES.map((status) => (
                <option key={status} value={status}>
                  {EDITION_STATUS_LABELS[status]}
                </option>
              ))}
            </select>
          </Stack>
        </div>

        <div className="cap-cluster">
          <button type="submit" disabled={submitting} className="cap-btn" data-variant="primary">
            {submitting ? "Creating..." : "Create meeting"}
          </button>
          <ButtonLink to="/admin" variant="link">
            Cancel
          </ButtonLink>
        </div>
      </Stack>
    </div>
  );
}
