import { useState } from "react";
import { Field } from "capsomer/react/field";
import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { TextField } from "capsomer/react/field";
import { redirect, useActionData } from "react-router";
import { AdminForm } from "~/components/admin-form";
import { FieldPair, FormSection } from "~/components/form-layout";
import { errorFor, fieldErrorsOf } from "~/lib/field-errors";
import type { Route } from "./+types/admin.editions.new";
import { AdminPage } from "~/components/admin-page";
import { pageTitle } from "~/lib/site-meta";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { requireArea } from "~/lib/auth.server";
import { getDataAccess } from "~/lib/data-access";
import {
  EDITION_STATUSES,
  EDITION_STATUS_HELP,
  EDITION_STATUS_LABELS,
  EDITION_YEAR_MAX,
  EDITION_YEAR_MIN,
  SEASONS,
  SEASON_LABELS,
  meetingName,
  meetingYear,
  newMeetingName,
  type EditionStatus,
  type Season,
} from "~/lib/vocab";
import { readForm } from "@dustinedwards/site-runtime/body";
import { formError, FORM_LIMIT } from "~/lib/form.server";
import { NativeSelect } from "capsomer/react/select-native";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "New Meeting"));
}

export async function loader({ request }: Route.LoaderArgs) {
  await requireArea(request, "meetings");
  return null;
}

export async function action({ request, context }: Route.ActionArgs) {
  const { actor } = await requireArea(request, "meetings");

  const form = await readForm(request, FORM_LIMIT);
  const season = String(form.get("season") ?? "");
  const year = meetingYear(String(form.get("year") ?? ""));
  const status = String(form.get("status") ?? "draft");

  if (!(SEASONS as readonly string[]).includes(season)) {
    return { error: "Season must be spring or fall." };
  }
  if (year === null) {
    return {
      fieldErrors: [
        {
          id: "year",
          text: `Enter a four digit year between ${EDITION_YEAR_MIN} and ${EDITION_YEAR_MAX}.`,
        },
      ],
    };
  }
  if (!EDITION_STATUSES.includes(status as EditionStatus)) {
    return { error: "Choose a valid status." };
  }

  const { env } = context.get(cloudflareContext);
  try {
    const created = await getDataAccess(env).editions.create(actor, {
      name: newMeetingName(String(form.get("name") ?? ""), season as Season, year),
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
  const status = useActionStatus(actionData);
  const errors = fieldErrorsOf(actionData);
  const [season, setSeason] = useState<Season>("spring");
  const [year, setYear] = useState("");
  const [stage, setStage] = useState<EditionStatus>("draft");
  const typedYear = meetingYear(year);

  return (
    <AdminPage title="New Meeting" crumbs={[{ label: "Meetings", href: "/admin" }]}>
      <FormStatus status={status} />

      <AdminForm
        intent="create"
        submit="Create Meeting"
        busy="Creating..."
        cancelTo="/admin"
        errors={errors}
        post={actionData}
      >
        <FormSection title="Meeting">
          <FieldPair>
            <Field label="Season" id="season">
              <NativeSelect
                id="season"
                name="season"
                value={season}
                onChange={(e) => setSeason(e.target.value as Season)}
                options={SEASONS.map((value) => ({ value, label: SEASON_LABELS[value] }))}
              />
            </Field>
            <TextField
              id="year"
              label="Year"
              name="year"
              type="number"
              inputMode="numeric"
              min={EDITION_YEAR_MIN}
              max={EDITION_YEAR_MAX}
              required
              value={year}
              onChange={(e) => setYear(e.target.value)}
              error={errorFor(errors, "year")}
            />
          </FieldPair>
          <TextField
            id="name"
            label="Name"
            name="name"
            type="text"
            help={
              typedYear
                ? `Leave blank to use “${meetingName(season, typedYear)}”.`
                : "Leave blank to use the season and year."
            }
          />
          <Field label="Stage" id="status" help={EDITION_STATUS_HELP[stage]}>
            <NativeSelect
              id="status"
              name="status"
              value={stage}
              onChange={(e) => setStage(e.target.value as EditionStatus)}
              options={EDITION_STATUSES.filter(
                // These need a topic or a start date, which are set once the meeting is made.
                (value) => value !== "submission_open" && value !== "scheduled",
              ).map((value) => ({
                value,
                label: EDITION_STATUS_LABELS[value],
              }))}
            />
          </Field>
        </FormSection>
      </AdminForm>
    </AdminPage>
  );
}
