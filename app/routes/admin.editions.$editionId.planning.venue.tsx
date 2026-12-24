import { useActionData } from "react-router";
import { env } from "cloudflare:workers";
import { formatDate } from "capsomer/behavior/time";
import { Empty } from "capsomer/react/empty";
import { ButtonLink } from "capsomer/react/link";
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
import { ContactFields, MealFields, NoteField } from "~/components/plan-fields";
import { PlanEditor, PlanningPage, PlanRow, PlanSection } from "~/components/planning-page";
import { RegistrationNeeds } from "~/components/registration-needs";
import { requireMeetingRead } from "~/lib/auth.server";
import { can, getDataAccess, isAdmin, runsRegistrations } from "~/lib/data-access";
import { fieldErrorsOf } from "~/lib/field-errors";
import { runAdminIntent } from "~/lib/form.server";
import { meetingDay } from "~/lib/format";
import {
  planForm,
  planMeeting,
  readContact,
  readMeal,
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
  // As on the Registrations page: the counts for whoever runs registrations, the dietary answers only for an admin.
  const needs = registrations && registrationNeeds(registrations, isAdmin(actor));
  const style = { style: "weekday", zone: "UTC" } as const;
  return {
    ...plan,
    edition,
    now: Date.now(),
    needs,
    canSetPlace: can(actor, "meetings"),
    meals: plan.meals.map((meal) => ({
      ...meal,
      dayText: meal.servedOn && formatDate(`${meal.servedOn}T12:00:00Z`, style),
      timeText:
        meal.servedAt &&
        formatDate(`2000-01-01T${meal.servedAt}:00Z`, { style: "time", zone: "UTC" }),
      people: meal.headcount ?? needs?.active ?? null,
    })),
  };
}

export async function action({ request, params }: Route.ActionArgs) {
  const { editionId } = params;
  const { actor, planning, form, id, suffix, intent, back } = await planForm(request, editionId);
  return runAdminIntent(intent, back, {
    "save-notes": () => planning.saveVenueNotes(actor, editionId, readVenueNotes(form)),
    "save-contact": () => planning.saveContact(actor, editionId, id, readContact(form, suffix)),
    "remove-contact": () => planning.removeContact(actor, editionId, id ?? ""),
    "save-meal": () => planning.saveMeal(actor, editionId, id, readMeal(form, suffix)),
    "remove-meal": () => planning.removeMeal(actor, editionId, id ?? ""),
  });
}

const NOTES = [
  { name: "rooms", label: "Rooms" },
  { name: "arrival", label: "Parking and Arrival" },
  { name: "equipment", label: "Equipment" },
  { name: "contract", label: "Contract and Deposits" },
] as const;

export default function PlanningVenue({ loaderData }: Route.ComponentProps) {
  const { edition, now, notes, contacts, meals, needs, canSetPlace } = loaderData;
  const actionData = useActionData<typeof action>();
  const { open, toggle } = useEditPanels(actionData);
  const noting = useAddPanel(actionData);
  const contact = useAddPanel(actionData);
  const meal = useAddPanel(actionData);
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
      <PlanSection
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
            keepScroll
          >
            <FormSection>
              {NOTES.map(({ name, label }) => (
                <NoteField key={name} id={name} name={name} label={label} value={notes[name]} />
              ))}
            </FormSection>
          </AdminForm>
        </AddPanel>
        {facts.length > 0 ? (
          <FactList facts={facts} />
        ) : (
          <Empty kind="nothing-yet" title="No venue yet." />
        )}
      </PlanSection>

      <PlanSection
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
            scope="-new"
            post={actionData}
            keepScroll
          >
            <ContactFields errors={contact.open ? errors : []} />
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
      </PlanSection>

      <PlanSection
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
            scope="-new"
            post={actionData}
            keepScroll
          >
            <MealFields
              errors={meal.open ? errors : []}
              day={meetingDay(edition.meetingStartsAt)}
            />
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
      </PlanSection>

      {needs ? <RegistrationNeeds needs={needs} /> : null}
    </PlanningPage>
  );
}
