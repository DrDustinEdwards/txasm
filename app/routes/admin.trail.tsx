import { STATE_NAME } from "~/lib/brand";
import { AdminForm } from "~/components/admin-form";
import { AddPanel, PanelButton, useAddPanel } from "~/components/form-layout";
import { ListSection } from "~/components/list-section";
import { IntentForm } from "~/components/intent-form";
import { AdminList, type AdminListColumn } from "~/components/admin-list";
import { EditToggle, useOpenRows } from "~/components/row-edit";
import { PLAIN_SPEC, plainView, queryList, type ListSpec } from "capsomer/behavior/admin-list";
import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { Stack } from "capsomer/react/stack";
import type { ReactNode } from "react";
import { useActionData } from "react-router";
import { Check, Field, TextField } from "capsomer/react/field";
import { Empty } from "capsomer/react/empty";
import { Pill } from "capsomer/react/status";
import "capsomer/disclosure.css";
import "~/styles/admin-pages.css";
import { Disclosure } from "capsomer/react/disclosure";
import type { Route } from "./+types/admin.trail";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { requireArea } from "~/lib/auth.server";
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

type TrailMeeting = Awaited<
  ReturnType<ReturnType<typeof getDataAccess>["trail"]["getPage"]>
>["meetings"][number];
type City = Route.ComponentProps["loaderData"]["cities"][number];
type Meeting = Route.ComponentProps["loaderData"]["list"]["rows"][number];
type National = Route.ComponentProps["loaderData"]["national"][number];

/** The meetings table's address: ?q=&show=&sort=&dir=&page=. The cities and national meetings are short, plain tables. */
const spec: ListSpec<TrailMeeting> = {
  search: (row) => `${meetingLabel(row)} ${row.cityName ?? ""} ${row.note ?? ""}`,
  filters: [
    {
      key: "show",
      label: "Show",
      options: [
        { value: "all", label: "All Meetings", test: () => true },
        { value: "person", label: "In Person", test: (row) => !row.virtual && !row.noMeeting },
        { value: "online", label: "Online", test: (row) => row.virtual },
        { value: "none", label: "No Meeting", test: (row) => row.noMeeting },
      ],
    },
  ],
  sorts: {
    when: (row) => row.year * 10 + (row.season === "fall" ? 5 : 0),
    city: (row) => row.cityName,
  },
  sort: { key: "when", dir: "desc" },
  perPage: 30,
};

export async function loader({ request, context }: Route.LoaderArgs) {
  await requireArea(request, "content");
  const da = getDataAccess(context.get(cloudflareContext).env);
  const [page, national] = await Promise.all([
    da.trail.getPage({ stored: true }),
    da.trailNational.list(),
  ]);
  const { matching: _matching, ...list } = queryList(page.meetings, new URL(request.url), spec);
  return { list, cities: page.allCities, national };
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

function readNational(form: FormData) {
  return {
    year: number(form, "year", "Year"),
    city: String(form.get("city") ?? ""),
    name: String(form.get("name") ?? ""),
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
  const { actor } = await requireArea(request, "content");
  const form = await readForm(request, FORM_LIMIT);
  const { intent, id = "" } = Object.fromEntries(form) as Record<string, string>;
  const da = getDataAccess(context.get(cloudflareContext).env);
  const { trail, trailNational } = da;

  const handlers: Record<string, () => Promise<unknown>> = {
    "city-create": () => trail.createCity(actor, readCity(form)),
    "city-update": () => trail.updateCity(actor, id, readCity(form)),
    "city-remove": () => trail.removeCity(actor, id),
    "meeting-create": () => trail.createMeeting(actor, readMeeting(form)),
    "meeting-update": () => trail.updateMeeting(actor, id, readMeeting(form)),
    "meeting-remove": () => trail.removeMeeting(actor, id),
    "national-create": () => trailNational.create(actor, readNational(form)),
    "national-update": () => trailNational.update(actor, id, readNational(form)),
    "national-remove": () => trailNational.remove(actor, id),
  };
  return runAdminIntent(intent ?? "", "/admin/trail", handlers);
}

function NationalFields({ row }: { row?: National }) {
  const p = row ? `n-${row.id}` : "new-national";
  return (
    <div className="cap-grid" data-cols="3">
      <TextField
        id={`${p}-year`}
        name="year"
        label="Year"
        inputMode="numeric"
        defaultValue={row?.year ?? ""}
      />
      <TextField id={`${p}-city`} name="city" label="City" defaultValue={row?.city ?? ""} />
      <TextField id={`${p}-name`} name="name" label="Meeting" defaultValue={row?.name ?? ""} />
    </div>
  );
}

function CityFields({ row }: { row?: City }) {
  const p = row ? `c-${row.id}` : "new-city";
  return (
    <div className="cap-grid" data-cols="2">
      <TextField id={`${p}-name`} name="name" label="City" defaultValue={row?.name ?? ""} />
      <TextField
        id={`${p}-region`}
        name="region"
        label="State or Country"
        defaultValue={row?.region ?? ""}
        help={`Leave blank for ${STATE_NAME}. Otherwise LA, Mexico, and so on.`}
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
          <NativeSelect
            name="cityId"
            defaultValue={row?.cityId ?? ""}
            options={[
              { value: "", label: "Not Recorded" },
              ...cities.map((c) => ({
                value: c.id,
                label: c.region ? `${c.name}, ${c.region}` : c.name,
              })),
            ]}
          />
        </Field>
      </div>
      <Check name="virtual" defaultChecked={row?.virtual ?? false} label="Held Online" />
      <Check
        name="noMeeting"
        defaultChecked={row?.noMeeting ?? false}
        label="No Meeting This Season"
      />
      <div className="cap-grid" data-cols="2">
        <TextField id={`${p}-note`} name="note" label="Footnote" defaultValue={row?.note ?? ""} />
        <TextField
          id={`${p}-noteHref`}
          name="noteHref"
          label="Footnote Link"
          type="url"
          defaultValue={row?.noteHref ?? ""}
        />
      </div>
    </div>
  );
}

export default function AdminTrail({ loaderData }: Route.ComponentProps) {
  const { list, cities, national } = loaderData;
  const actionData = useActionData<typeof action>();
  const status = useActionStatus(actionData);
  const { open, toggle } = useOpenRows();
  const addMeeting = useAddPanel(actionData, "meeting-create");
  const addNational = useAddPanel(actionData, "national-create");
  const addCity = useAddPanel(actionData, "city-create");

  const remove = (id: string, intent: string, title: string, what: string) => (
    <ConfirmForm
      intent={intent}
      fields={{ id }}
      variant="default"
      confirm={{
        title,
        body: ["It comes off the meetings trail. This cannot be undone."],
        action: "Remove",
      }}
    >
      Remove<span className="cap-sr-only"> {what}</span>
    </ConfirmForm>
  );
  const panel = (id: string, form: ReactNode, removal: ReactNode) =>
    open.has(id) ? (
      <Stack gap={4}>
        {form}
        <div>{removal}</div>
      </Stack>
    ) : null;

  const meetingColumns: AdminListColumn<Meeting>[] = [
    { key: "when", header: "Meeting", sortable: true, cell: (m) => meetingLabel(m) },
    {
      key: "city",
      header: "City",
      sortable: true,
      phone: "key",
      cell: (m) => (m.noMeeting ? "–" : (m.cityName ?? "Not recorded")),
    },
    {
      key: "format",
      header: "Held",
      phone: "status",
      cell: (m) =>
        m.noMeeting ? (
          <Pill tone="muted">No Meeting</Pill>
        ) : m.virtual ? (
          <Pill tone="info">Online</Pill>
        ) : (
          "In Person"
        ),
    },
  ];
  const nationalColumns: AdminListColumn<National>[] = [
    { key: "year", header: "Year", cell: (n) => n.year },
    { key: "city", header: "City", phone: "key", cell: (n) => n.city },
    { key: "name", header: "Meeting", cell: (n) => n.name },
  ];
  const cityColumns: AdminListColumn<City>[] = [
    {
      key: "name",
      header: "City",
      cell: (c) => (c.region ? `${c.name}, ${c.region}` : c.name),
    },
    {
      key: "where",
      header: "Latitude, Longitude",
      phone: "key",
      cell: (c) => `${c.latitude}, ${c.longitude}`,
    },
  ];

  return (
    <AdminPage title="Trail">
      <FormStatus status={status} />

      <ListSection
        id="meetings-heading"
        title="Meetings"
        aside={<PanelButton panel={addMeeting}>Add Meeting</PanelButton>}
      >
        <AddPanel open={addMeeting.open} title="Add Meeting" id="meeting-create">
          <AdminForm
            intent="meeting-create"
            submit="Add Meeting"
            busy="Adding..."
            onCancel={addMeeting.hide}
            post={actionData}
          >
            <MeetingFields cities={cities} />
          </AdminForm>
        </AddPanel>
        <AdminList
          base="/admin/trail"
          spec={spec}
          view={list}
          columns={meetingColumns}
          caption="Meetings, newest first"
          noun="meetings"
          searchLabel="Search Meetings"
          rowName={(m) => meetingLabel(m)}
          rowAction={(m) => (
            <EditToggle
              open={open.has(m.id)}
              onToggle={() => toggle(m.id)}
              subject={meetingLabel(m)}
            />
          )}
          rowDetail={(m) =>
            panel(
              m.id,
              <IntentForm
                intent="meeting-update"
                fields={{ id: m.id }}
                submit="Save Meeting"
                size="sm"
                gap={4}
              >
                <MeetingFields row={m} cities={cities} />
              </IntentForm>,
              remove(m.id, "meeting-remove", `Remove ${meetingLabel(m)}?`, meetingLabel(m)),
            )
          }
          empty={<Empty kind="nothing-yet" title="No meetings on the trail yet." />}
        />
      </ListSection>

      <ListSection
        id="national-heading"
        title={`National Meetings in ${STATE_NAME}`}
        aside={<PanelButton panel={addNational}>Add National Meeting</PanelButton>}
      >
        <AddPanel open={addNational.open} title="Add National Meeting" id="national-create">
          <AdminForm
            intent="national-create"
            submit="Add National Meeting"
            busy="Adding..."
            onCancel={addNational.hide}
            post={actionData}
          >
            <NationalFields />
          </AdminForm>
        </AddPanel>
        <AdminList
          base="/admin/trail"
          spec={PLAIN_SPEC}
          view={plainView(national)}
          columns={nationalColumns}
          caption="National meetings, newest first"
          noun="national meetings"
          searchLabel="Search National Meetings"
          rowName={(n) => `${n.year} ${n.name}`}
          rowAction={(n) => (
            <EditToggle
              open={open.has(n.id)}
              onToggle={() => toggle(n.id)}
              subject={`${n.year} ${n.name}`}
            />
          )}
          rowDetail={(n) =>
            panel(
              n.id,
              <IntentForm
                intent="national-update"
                fields={{ id: n.id }}
                submit="Save National Meeting"
                size="sm"
                gap={4}
              >
                <NationalFields row={n} />
              </IntentForm>,
              remove(n.id, "national-remove", `Remove ${n.year} ${n.name}?`, `${n.year} ${n.name}`),
            )
          }
          empty={<Empty kind="nothing-yet" title="No national meetings listed yet." />}
        />
      </ListSection>

      <ListSection
        id="cities-heading"
        title="Cities"
        aside={<PanelButton panel={addCity}>Add City</PanelButton>}
      >
        <AddPanel open={addCity.open} title="Add City" id="city-create">
          <AdminForm
            intent="city-create"
            submit="Add City"
            busy="Adding..."
            onCancel={addCity.hide}
            post={actionData}
          >
            <CityFields />
          </AdminForm>
        </AddPanel>
        <Disclosure
          summary={`All Cities (${cities.length})`}
          variant="card"
          size="sm"
          marker="triangle"
        >
          <AdminList
            base="/admin/trail"
            spec={PLAIN_SPEC}
            view={plainView(cities)}
            columns={cityColumns}
            caption="Cities"
            noun="cities"
            searchLabel="Search Cities"
            rowName={(c) => c.name}
            rowAction={(c) => (
              <EditToggle open={open.has(c.id)} onToggle={() => toggle(c.id)} subject={c.name} />
            )}
            rowDetail={(c) =>
              panel(
                c.id,
                <IntentForm
                  intent="city-update"
                  fields={{ id: c.id }}
                  submit="Save City"
                  size="sm"
                  gap={4}
                >
                  <CityFields row={c} />
                </IntentForm>,
                remove(c.id, "city-remove", `Remove ${c.name}?`, c.name),
              )
            }
            empty={<Empty kind="nothing-yet" title="No cities yet." />}
          />
        </Disclosure>
      </ListSection>
    </AdminPage>
  );
}
