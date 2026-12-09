import { IntentForm } from "~/components/intent-form";
import { EditDisclosure } from "~/components/hidden-subject";
import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { Stack } from "capsomer/react/stack";
import { useActionData } from "react-router";
import { Field, TextField } from "capsomer/react/field";
import { Text } from "capsomer/react/text";
import { Empty } from "capsomer/react/empty";
import { Pill } from "capsomer/react/status";
import "capsomer/disclosure.css";
import "~/styles/admin-pages.css";
import { Disclosure } from "capsomer/react/disclosure";
import type { Route } from "./+types/admin.trail";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { requireAdmin } from "~/lib/auth.server";
import { getDataAccess } from "~/lib/data-access";
import { SEASON_LABELS, SEASONS, type Season } from "~/lib/vocab";
import { meetingLabel } from "~/lib/trail";
import { AdminPage } from "~/components/admin-page";
import { pageTitle } from "~/lib/site-meta";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { readForm } from "@dustinedwards/site-runtime/body";
import { runAdminIntent, optionalId, FORM_LIMIT } from "~/lib/form.server";
import { ValidationError } from "~/lib/data-access/core";
import { ConfirmForm } from "~/components/confirm-form";
import { NativeSelect } from "capsomer/react/select-native";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Trail"));
}

export async function loader({ request, context }: Route.LoaderArgs) {
  await requireAdmin(request);
  const da = getDataAccess(context.get(cloudflareContext).env);
  const page = await da.trail.getPage({ stored: true });
  return { meetings: page.meetings, cities: page.allCities };
}

function number(form: FormData, key: string, label: string): number {
  const raw = String(form.get(key) ?? "").trim();
  const n = Number(raw);
  if (raw === "" || !Number.isFinite(n)) throw new ValidationError(`${label} is a number.`);
  return n;
}

function readCity(form: FormData) {
  return {
    name: String(form.get("name") ?? ""),
    region: String(form.get("region") ?? ""),
    latitude: number(form, "latitude", "Latitude"),
    longitude: number(form, "longitude", "Longitude"),
  };
}

function readMeeting(form: FormData) {
  return {
    year: number(form, "year", "Year"),
    season: String(form.get("season") ?? "") as Season,
    cityId: optionalId(form.get("cityId")),
    virtual: form.get("virtual") === "on",
    noMeeting: form.get("noMeeting") === "on",
    note: String(form.get("note") ?? ""),
    noteHref: String(form.get("noteHref") ?? ""),
  };
}

export async function action({ request, context }: Route.ActionArgs) {
  const { actor } = await requireAdmin(request);
  const form = await readForm(request, FORM_LIMIT);
  const { intent, id = "" } = Object.fromEntries(form) as Record<string, string>;
  const trail = getDataAccess(context.get(cloudflareContext).env).trail;

  const handlers: Record<string, () => Promise<unknown>> = {
    "city-create": () => trail.createCity(actor, readCity(form)),
    "city-update": () => trail.updateCity(actor, id, readCity(form)),
    "city-remove": () => trail.removeCity(actor, id),
    "meeting-create": () => trail.createMeeting(actor, readMeeting(form)),
    "meeting-update": () => trail.updateMeeting(actor, id, readMeeting(form)),
    "meeting-remove": () => trail.removeMeeting(actor, id),
  };
  return runAdminIntent(intent ?? "", "/admin/trail", handlers);
}

type City = Route.ComponentProps["loaderData"]["cities"][number];
type Meeting = Route.ComponentProps["loaderData"]["meetings"][number];

function CityFields({ row }: { row?: City }) {
  const p = row ? `c-${row.id}` : "new-city";
  return (
    <div className="cap-grid" data-cols="2">
      <TextField id={`${p}-name`} name="name" label="City" defaultValue={row?.name ?? ""} />
      <TextField
        id={`${p}-region`}
        name="region"
        label="State or country"
        defaultValue={row?.region ?? ""}
        help="Leave blank for Texas. Otherwise LA, Mexico, and so on."
      />
      <TextField
        id={`${p}-latitude`}
        name="latitude"
        label="Latitude"
        inputMode="decimal"
        defaultValue={row?.latitude ?? ""}
        help="Decimal degrees, north is positive. Austin is 30.2672."
      />
      <TextField
        id={`${p}-longitude`}
        name="longitude"
        label="Longitude"
        inputMode="decimal"
        defaultValue={row?.longitude ?? ""}
        help="Decimal degrees, west is negative. Austin is -97.7431."
      />
    </div>
  );
}

function MeetingFields({ row, cities }: { row?: Meeting; cities: City[] }) {
  const p = row ? `m-${row.id}` : "new-meeting";
  return (
    <div className="cap-stack" data-gap="4">
      <div className="cap-grid" data-cols="3">
        <TextField
          id={`${p}-year`}
          name="year"
          label="Year"
          inputMode="numeric"
          defaultValue={row?.year ?? ""}
        />
        <Field label="Season" id={`${p}-season`}>
          <NativeSelect
            name="season"
            defaultValue={row?.season ?? "fall"}
            options={SEASONS.map((s) => ({ value: s, label: SEASON_LABELS[s] }))}
          />
        </Field>
        <Field label="City" id={`${p}-city`}>
          <select name="cityId" defaultValue={row?.cityId ?? ""} className="cap-select">
            <option value="">Not recorded</option>
            {cities.map((c) => (
              <option key={c.id} value={c.id}>
                {c.region ? `${c.name}, ${c.region}` : c.name}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <label className="cap-check">
        <input type="checkbox" name="virtual" defaultChecked={row?.virtual ?? false} />
        Held online
      </label>
      <label className="cap-check">
        <input type="checkbox" name="noMeeting" defaultChecked={row?.noMeeting ?? false} />
        No meeting this season
      </label>
      <div className="cap-grid" data-cols="2">
        <TextField id={`${p}-note`} name="note" label="Footnote" defaultValue={row?.note ?? ""} />
        <TextField
          id={`${p}-noteHref`}
          name="noteHref"
          label="Footnote link"
          type="url"
          defaultValue={row?.noteHref ?? ""}
        />
      </div>
    </div>
  );
}

function RemoveForm({
  id,
  intent,
  title,
  what,
}: {
  id: string;
  intent: string;
  title: string;
  what: string;
}) {
  return (
    <ConfirmForm intent={intent} fields={{ id: id }} confirm={{ title, action: "Remove" }}>
      Remove<span className="cap-sr-only"> {what}</span>
    </ConfirmForm>
  );
}

export default function AdminTrail({ loaderData }: Route.ComponentProps) {
  const { meetings, cities } = loaderData;
  const actionData = useActionData<typeof action>();
  const status = useActionStatus(actionData);

  return (
    <AdminPage title="Trail">
      <FormStatus status={status} />

      <Stack as="section" gap={3} aria-labelledby="meetings-heading">
        <h2 id="meetings-heading" className="subsection-title">
          Meetings
        </h2>
        <Disclosure summary="Add a meeting" size="sm" marker="triangle">
          <IntentForm intent="meeting-create" submit="Add meeting" busy="Adding...">
            {" "}
            <MeetingFields cities={cities} />
          </IntentForm>
        </Disclosure>
        {meetings.length === 0 ? (
          <Empty kind="nothing-yet" title="No meetings on the trail yet." />
        ) : null}
        {meetings.length > 0 ? (
          <ul className="divided" aria-label="Meetings, newest first">
            {meetings.map((m) => (
              <li key={m.id} className="row-pad">
                <Stack gap={2}>
                  <div className="cap-spread">
                    <span className="cap-cluster">
                      <strong>{meetingLabel(m)}</strong>
                      <Text as="span" size="small" tone="muted">
                        {m.noMeeting ? "No meeting" : (m.cityName ?? "City not recorded")}
                      </Text>
                      {m.virtual ? <Pill tone="info">Online</Pill> : null}
                    </span>
                    <RemoveForm
                      id={m.id}
                      intent="meeting-remove"
                      title={`Remove ${meetingLabel(m)}?`}
                      what={meetingLabel(m)}
                    />
                  </div>
                  <EditDisclosure label="Edit" subject={meetingLabel(m)}>
                    <IntentForm
                      intent="meeting-update"
                      fields={{ id: m.id }}
                      submit="Save"
                      size="sm"
                      gap={4}
                    >
                      {" "}
                      <MeetingFields row={m} cities={cities} />
                    </IntentForm>
                  </EditDisclosure>
                </Stack>
              </li>
            ))}
          </ul>
        ) : null}
      </Stack>

      <Stack as="section" gap={3} aria-labelledby="cities-heading">
        <h2 id="cities-heading" className="subsection-title">
          Cities
        </h2>
        <Disclosure summary="Add a city" size="sm" marker="triangle">
          <IntentForm intent="city-create" submit="Add city" busy="Adding...">
            {" "}
            <CityFields />
          </IntentForm>
        </Disclosure>
        <Disclosure
          summary={`All cities (${cities.length})`}
          variant="card"
          size="sm"
          marker="triangle"
        >
          <ul className="divided" aria-label="Cities">
            {cities.map((c) => (
              <li key={c.id} className="row-pad">
                <Stack gap={2}>
                  <div className="cap-spread">
                    <span className="cap-cluster">
                      <strong>{c.region ? `${c.name}, ${c.region}` : c.name}</strong>
                      <Text as="span" size="small" tone="muted">
                        {c.latitude}, {c.longitude}
                      </Text>
                    </span>
                    <RemoveForm
                      id={c.id}
                      intent="city-remove"
                      title={`Remove ${c.name}?`}
                      what={c.name}
                    />
                  </div>
                  <EditDisclosure label="Edit" subject={c.name}>
                    <IntentForm
                      intent="city-update"
                      fields={{ id: c.id }}
                      submit="Save"
                      size="sm"
                      gap={4}
                    >
                      {" "}
                      <CityFields row={c} />
                    </IntentForm>
                  </EditDisclosure>
                </Stack>
              </li>
            ))}
          </ul>
        </Disclosure>
      </Stack>
    </AdminPage>
  );
}
