import { useActionData } from "react-router";
import { env } from "cloudflare:workers";
import { formatDate } from "capsomer/behavior/time";
import { Empty } from "capsomer/react/empty";
import { ButtonLink } from "capsomer/react/link";
import { Stack } from "capsomer/react/stack";
import { Title } from "capsomer/react/text";
import { plural } from "@drdustinedwards/site-helpers/text";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import type { Route } from "./+types/admin.editions.$editionId.planning.venue";
import { AdminForm } from "~/components/admin-form";
import { FactList } from "~/components/fact-list";
import {
  AddPanel,
  FormSection,
  PanelButton,
  useAddPanel,
  useEditPanels,
} from "~/components/form-layout";
import { ListSection } from "~/components/list-section";
import { ContactFields, MealFields, NoteField, RoomFields } from "~/components/plan-fields";
import { PlanEditor, PlanningPage, PlanRow } from "~/components/planning-page";
import { RegistrationNeeds } from "~/components/registration-needs";
import { requireMeetingRead } from "~/lib/auth.server";
import { can, getDataAccess, isChair, runsRegistrations } from "~/lib/data-access";
import { fieldErrorsOf } from "~/lib/field-errors";
import { meetingDay } from "~/lib/format";
import {
  planForm,
  planMeeting,
  readContact,
  readMeal,
  readRoom,
  readVenueNotes,
} from "~/lib/planning-form.server";
import { registrationNeeds } from "~/lib/registration-needs";
import { pageTitle } from "~/lib/site-meta";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Planning Venue and Food"));
}

export async function loader({ request, params }: Route.LoaderArgs) {
  const { actor } = await requireMeetingRead(request, params.editionId);
  const da = getDataAccess(env);
  const [edition, plan, registrations] = await Promise.all([
    planMeeting(actor, params.editionId),
    da.planning.venue(actor, params.editionId),
    runsRegistrations(actor, params.editionId)
      ? da.registrations.listForEdition(actor, params.editionId)
      : null,
  ]);
  // As on the Registrations page: the counts for whoever runs registrations, the dietary answers only for the chair.
  const needs = registrations && registrationNeeds(registrations, isChair(actor, params.editionId));
  const dayText = (day: string) =>
    formatDate(`${day}T12:00:00Z`, { style: "weekday", zone: "UTC" });
  const clock = (time: string | null) =>
    time && formatDate(`2000-01-01T${time}:00Z`, { style: "time", zone: "UTC" });
  const roomDays = [...new Set(plan.rooms.map((room) => room.usedOn))].map((day) => ({
    day: day && dayText(day),
    rooms: plan.rooms
      .filter((room) => room.usedOn === day)
      .map((room) => ({
        ...room,
        timeText: [clock(room.startsAt), clock(room.endsAt)].filter(Boolean).join("–"),
      })),
  }));
  return {
    ...plan,
    edition,
    now: Date.now(),
    needs,
    canSetPlace: can(actor, "meetings", params.editionId),
    roomDays,
    meals: plan.meals.map((meal) => ({
      ...meal,
      dayText: meal.servedOn && dayText(meal.servedOn),
      timeText: clock(meal.servedAt),
      people: meal.headcount ?? needs?.active ?? null,
    })),
  };
}

export async function action({ request, params }: Route.ActionArgs) {
  const { editionId } = params;
  const { actor, planning, form, id, run } = await planForm(request, editionId);
  return run({
    "save-notes": () => planning.saveVenueNotes(actor, editionId, readVenueNotes(form)),
    "save-room": () => planning.saveRoom(actor, editionId, id, readRoom(form)),
    "remove-room": () => planning.removeRoom(actor, editionId, id ?? ""),
    "save-contact": () => planning.saveContact(actor, editionId, id, readContact(form)),
    "remove-contact": () => planning.removeContact(actor, editionId, id ?? ""),
    "save-meal": () => planning.saveMeal(actor, editionId, id, readMeal(form)),
    "remove-meal": () => planning.removeMeal(actor, editionId, id ?? ""),
  });
}

const NOTES = [
  { name: "arrival", label: "Parking and Arrival" },
  { name: "equipment", label: "Equipment" },
  { name: "contract", label: "Contract and Deposits" },
] as const;

export default function PlanningVenue({ loaderData }: Route.ComponentProps) {
  const { edition, now, notes, contacts, meals, roomDays, needs, canSetPlace } = loaderData;
  const actionData = useActionData<typeof action>();
  const { open, toggle } = useEditPanels(actionData);
  const noting = useAddPanel(actionData, "save-notes");
  const room = useAddPanel(actionData, "save-room");
  const contact = useAddPanel(actionData, "save-contact");
  const meal = useAddPanel(actionData, "save-meal");
  const errors = fieldErrorsOf(actionData);

  const facts = [
    { label: "Venue", value: edition.venueName },
    { label: "Address", value: edition.venueAddress },
    { label: "City", value: edition.city },
    ...NOTES.map(({ name, label }) => ({
      label,
      value: notes[name] && <span className="plan-lines">{notes[name]}</span>,
    })),
  ].filter((fact) => fact.value);

  return (
    <PlanningPage edition={edition} tab="venue" now={now} post={actionData}>
      <ListSection
        id="venue-heading"
        title="Venue"
        aside={
          <div className="cap-cluster">
            {canSetPlace ? (
              <ButtonLink to={`/admin/editions/${edition.id}/settings`}>Edit Place</ButtonLink>
            ) : null}
            <PanelButton panel={noting}>Edit Notes</PanelButton>
          </div>
        }
      >
        <AddPanel open={noting.open} title="Venue Notes" id="venue-notes">
          <AdminForm
            intent="save-notes"
            submit="Save Notes"
            busy="Saving..."
            onCancel={noting.hide}
            errors={errors}
            scope="-notes"
            post={actionData}
            keepScroll
          >
            <FormSection>
              {NOTES.map(({ name, label }) => (
                <NoteField
                  key={name}
                  id={`${name}-notes`}
                  name={name}
                  label={label}
                  value={notes[name]}
                  errors={errors}
                />
              ))}
            </FormSection>
          </AdminForm>
        </AddPanel>
        {facts.length > 0 ? (
          <FactList facts={facts} />
        ) : (
          <Empty kind="nothing-yet" title="No venue yet." />
        )}
      </ListSection>

      <ListSection
        id="rooms-heading"
        title="Rooms"
        aside={<PanelButton panel={room}>Add Room</PanelButton>}
      >
        <AddPanel open={room.open} title="Add Room" id="add-room">
          <AdminForm
            intent="save-room"
            submit="Add Room"
            busy="Adding..."
            onCancel={room.hide}
            errors={errors}
            scope="-room"
            post={actionData}
            keepScroll
          >
            <RoomFields errors={errors} day={meetingDay(edition.meetingStartsAt)} />
          </AdminForm>
        </AddPanel>
        {roomDays.length === 0 ? <Empty kind="nothing-yet" title="No rooms yet." /> : null}
        {roomDays.map(({ day, rooms }) => (
          <Stack key={day} gap={2}>
            <Title as="h3" size={5}>
              {day ?? "No Date"}
            </Title>
            <ul className="plan-list">
              {rooms.map((row) => (
                <PlanRow
                  key={row.id}
                  name={row.room}
                  open={open.has(row.id)}
                  onToggle={() => toggle(row.id)}
                  editor={
                    <PlanEditor
                      id={row.id}
                      name={row.room}
                      noun="Room"
                      kind="room"
                      onCancel={() => toggle(row.id)}
                      errors={errors}
                      post={actionData}
                    >
                      <RoomFields row={row} errors={errors} />
                    </PlanEditor>
                  }
                >
                  <span className="plan-name">{row.room}</span>
                  <span className="plan-meta">
                    {row.timeText ? <span className="tabular">{row.timeText}</span> : null}
                    {row.purpose ? <span>{row.purpose}</span> : null}
                  </span>
                  {row.note ? <span className="plan-note">{row.note}</span> : null}
                </PlanRow>
              ))}
            </ul>
          </Stack>
        ))}
      </ListSection>

      <ListSection
        id="contacts-heading"
        title="Contacts"
        aside={<PanelButton panel={contact}>Add Contact</PanelButton>}
      >
        <AddPanel open={contact.open} title="Add Contact" id="add-contact">
          <AdminForm
            intent="save-contact"
            submit="Add Contact"
            busy="Adding..."
            onCancel={contact.hide}
            errors={errors}
            scope="-contact"
            post={actionData}
            keepScroll
          >
            <ContactFields errors={errors} />
          </AdminForm>
        </AddPanel>
        {contacts.length > 0 ? (
          <ul className="plan-list">
            {contacts.map((row) => (
              <PlanRow
                key={row.id}
                name={row.name}
                open={open.has(row.id)}
                onToggle={() => toggle(row.id)}
                editor={
                  <PlanEditor
                    id={row.id}
                    name={row.name}
                    noun="Contact"
                    kind="contact"
                    onCancel={() => toggle(row.id)}
                    errors={errors}
                    post={actionData}
                  >
                    <ContactFields row={row} errors={errors} />
                  </PlanEditor>
                }
              >
                <span className="plan-name">{row.name}</span>
                <span className="plan-meta">
                  <span>{row.role}</span>
                  {row.organization ? <span>{row.organization}</span> : null}
                </span>
                {row.phone || row.email ? (
                  <span className="plan-meta plan-reach">
                    {row.phone ? (
                      <a href={`tel:${row.phone.replace(/[^\d+]/g, "")}`}>{row.phone}</a>
                    ) : null}
                    {row.email ? <a href={`mailto:${row.email}`}>{row.email}</a> : null}
                  </span>
                ) : null}
                {row.note ? <span className="plan-note">{row.note}</span> : null}
              </PlanRow>
            ))}
          </ul>
        ) : (
          <Empty kind="nothing-yet" title="No contacts yet." />
        )}
      </ListSection>

      <ListSection
        id="food-heading"
        title="Food"
        aside={<PanelButton panel={meal}>Add Meal</PanelButton>}
      >
        <AddPanel open={meal.open} title="Add Meal" id="add-meal">
          <AdminForm
            intent="save-meal"
            submit="Add Meal"
            busy="Adding..."
            onCancel={meal.hide}
            errors={errors}
            scope="-meal"
            post={actionData}
            keepScroll
          >
            <MealFields errors={errors} day={meetingDay(edition.meetingStartsAt)} />
          </AdminForm>
        </AddPanel>
        {meals.length > 0 ? (
          <ul className="plan-list">
            {meals.map((row) => (
              <PlanRow
                key={row.id}
                name={row.name}
                open={open.has(row.id)}
                onToggle={() => toggle(row.id)}
                editor={
                  <PlanEditor
                    id={row.id}
                    name={row.name}
                    noun="Meal"
                    kind="meal"
                    onCancel={() => toggle(row.id)}
                    errors={errors}
                    post={actionData}
                  >
                    <MealFields row={row} errors={errors} />
                  </PlanEditor>
                }
              >
                <span className="plan-name">{row.name}</span>
                <span className="plan-meta">
                  {row.dayText ? (
                    <span>{[row.dayText, row.timeText].filter(Boolean).join(", ")}</span>
                  ) : null}
                  {row.people === null ? null : (
                    <span>
                      {row.headcount === null
                        ? `${row.people} registered`
                        : plural(row.people, "person", "people")}
                    </span>
                  )}
                  {row.caterer ? <span>{row.caterer}</span> : null}
                </span>
                {row.note ? <span className="plan-note">{row.note}</span> : null}
              </PlanRow>
            ))}
          </ul>
        ) : (
          <Empty kind="nothing-yet" title="No meals yet." />
        )}
      </ListSection>

      {needs ? <RegistrationNeeds needs={needs} /> : null}
    </PlanningPage>
  );
}
