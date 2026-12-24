import { Check, Field, MoneyField, TextField } from "capsomer/react/field";
import { NativeSelect } from "capsomer/react/select-native";
import { FieldPair, FormSection } from "~/components/form-layout";
import { errorFor, type FieldError } from "~/lib/field-errors";
import {
  PLAN_AREA_LABELS,
  PLAN_AREAS,
  PLAN_LIMITS,
  PLAN_PAGES,
  type PlanStep,
} from "~/lib/planning";
import type {
  ContactInput,
  LineInput,
  LinkInput,
  MealInput,
  RoomInput,
  TaskInput,
} from "~/lib/data-access/planning-input";

// The fields of each thing in a plan, the same in its Add panel (no row: ids end in what it adds, "-task") and under its row.
type Of<T> = { row?: T & { id: string }; errors: FieldError[] };

const idsOf = (kind: string, row: { id: string } | undefined) => (name: string) =>
  `${name}-${row?.id ?? kind}`;

/** A few lines of plain text. */
export function NoteField({
  id,
  name,
  label = "Notes",
  value,
  errors,
}: {
  id: string;
  name: string;
  label?: string;
  value: string | null | undefined;
  errors: FieldError[];
}) {
  const { note } = PLAN_LIMITS;
  return (
    <Field
      label={label}
      id={id}
      help={`Up to ${note.toLocaleString("en-US")} characters.`}
      error={errorFor(errors, id)}
    >
      <textarea
        id={id}
        name={name}
        rows={2}
        maxLength={note}
        defaultValue={value ?? ""}
        className="cap-input"
      />
    </Field>
  );
}

const OWNERS = "plan-owners";
/** The names a task's Owner field offers, once per page; any other name can be typed. */
export function OwnerNames({ names }: { names: readonly string[] }) {
  return (
    <datalist id={OWNERS}>
      {names.map((name) => (
        <option key={name} value={name} />
      ))}
    </datalist>
  );
}

export function TaskFields({
  row,
  errors,
}: Of<Omit<TaskInput, "steps"> & { steps: PlanStep[] | null }>) {
  const at = idsOf("task", row);
  return (
    <FormSection>
      <TextField
        id={at("title")}
        label="Task"
        name="title"
        required
        maxLength={PLAN_LIMITS.name}
        defaultValue={row?.title ?? ""}
        error={errorFor(errors, at("title"))}
      />
      <FieldPair>
        <TextField
          id={at("owner")}
          label="Owner"
          name="owner"
          list={OWNERS}
          maxLength={PLAN_LIMITS.name}
          autoComplete="off"
          defaultValue={row?.owner ?? ""}
        />
        <TextField
          id={at("dueOn")}
          label="Due"
          name="dueOn"
          type="date"
          defaultValue={row?.dueOn ?? ""}
        />
      </FieldPair>
      <FieldPair>
        <Field label="Area" id={at("area")}>
          <NativeSelect
            id={at("area")}
            name="area"
            defaultValue={row?.area ?? PLAN_AREAS[0]}
            options={PLAN_AREAS.map((area) => ({ value: area, label: PLAN_AREA_LABELS[area] }))}
          />
        </Field>
        <Field label="Links To" id={at("page")}>
          <NativeSelect
            id={at("page")}
            name="page"
            defaultValue={row?.page ?? ""}
            options={[
              { value: "", label: "No Page" },
              ...PLAN_PAGES.map((page) => ({ value: page.id, label: page.label })),
            ]}
          />
        </Field>
      </FieldPair>
      <Field
        label="Steps"
        id={at("steps")}
        help={`One on each line, up to ${PLAN_LIMITS.steps}.`}
        error={errorFor(errors, at("steps"))}
      >
        <textarea
          id={at("steps")}
          name="steps"
          rows={3}
          defaultValue={row?.steps?.map((step) => step.title).join("\n")}
          className="cap-input"
        />
      </Field>
      <NoteField id={at("note")} name="note" value={row?.note} errors={errors} />
    </FormSection>
  );
}

export function LinkFields({ row, errors }: Of<LinkInput>) {
  const at = idsOf("link", row);
  return (
    <FormSection>
      <TextField
        id={at("label")}
        label="Name"
        name="label"
        required
        maxLength={PLAN_LIMITS.name}
        defaultValue={row?.label ?? ""}
        error={errorFor(errors, at("label"))}
      />
      <TextField
        id={at("url")}
        label="Link"
        name="url"
        type="url"
        required
        maxLength={PLAN_LIMITS.url}
        autoComplete="off"
        placeholder="https://"
        defaultValue={row?.url ?? ""}
        error={errorFor(errors, at("url"))}
      />
    </FormSection>
  );
}

export function RoomFields({ row, errors, day }: Of<RoomInput> & { day?: string }) {
  const at = idsOf("room", row);
  return (
    <FormSection>
      <FieldPair>
        <TextField
          id={at("room")}
          label="Room"
          name="room"
          required
          maxLength={PLAN_LIMITS.name}
          defaultValue={row?.room ?? ""}
          error={errorFor(errors, at("room"))}
        />
        <TextField
          id={at("usedOn")}
          label="Date"
          name="usedOn"
          type="date"
          defaultValue={row ? (row.usedOn ?? "") : (day ?? "")}
        />
      </FieldPair>
      <FieldPair>
        <TextField
          id={at("startsAt")}
          label="From"
          name="startsAt"
          type="time"
          defaultValue={row?.startsAt ?? ""}
        />
        <TextField
          id={at("endsAt")}
          label="To"
          name="endsAt"
          type="time"
          defaultValue={row?.endsAt ?? ""}
        />
      </FieldPair>
      <TextField
        id={at("purpose")}
        label="Used For"
        name="purpose"
        maxLength={PLAN_LIMITS.name}
        defaultValue={row?.purpose ?? ""}
      />
      <NoteField
        id={at("note")}
        name="note"
        label="Tables, Chairs, and Notes"
        value={row?.note}
        errors={errors}
      />
    </FormSection>
  );
}

const SECTIONS = "plan-sections";
/** The headings a budget line's Heading field offers, once per page; any other can be typed. */
export function SectionNames({ names }: { names: readonly string[] }) {
  return (
    <datalist id={SECTIONS}>
      {names.map((name) => (
        <option key={name} value={name} />
      ))}
    </datalist>
  );
}

export function LineFields({ row, errors }: Of<LineInput>) {
  const at = idsOf("line", row);
  return (
    <FormSection>
      <FieldPair>
        <Field label="Kind" id={at("kind")}>
          <NativeSelect
            id={at("kind")}
            name="kind"
            defaultValue={row?.kind ?? "expense"}
            options={[
              { value: "expense", label: "Expense" },
              { value: "income", label: "Income" },
            ]}
          />
        </Field>
        <TextField
          id={at("section")}
          label="Heading"
          name="section"
          list={SECTIONS}
          maxLength={PLAN_LIMITS.name}
          autoComplete="off"
          defaultValue={row?.section ?? ""}
        />
      </FieldPair>
      <TextField
        id={at("label")}
        label="Line"
        name="label"
        required
        maxLength={PLAN_LIMITS.name}
        defaultValue={row?.label ?? ""}
        error={errorFor(errors, at("label"))}
      />
      <FieldPair>
        <TextField
          id={at("quantity")}
          label="Quantity"
          name="quantity"
          type="number"
          inputMode="numeric"
          min={0}
          step={1}
          defaultValue={row ? (row.quantity ?? "") : 1}
          help="Blank is one for each person."
        />
        <MoneyField
          id={at("unit")}
          name="unit"
          label="Unit Price"
          defaultCents={row?.unitCents}
          error={errorFor(errors, at("unit"))}
        />
      </FieldPair>
      <FieldPair>
        <MoneyField
          id={at("actual")}
          name="actual"
          label="Actual"
          defaultCents={row?.actualCents}
          error={errorFor(errors, at("actual"))}
          help="What was paid, with tax."
        />
      </FieldPair>
      <Check name="taxed" label="Taxed Expense" defaultChecked={row?.taxed ?? false} />
      <NoteField id={at("note")} name="note" value={row?.note} errors={errors} />
    </FormSection>
  );
}

export function ContactFields({ row, errors }: Of<ContactInput>) {
  const at = idsOf("contact", row);
  return (
    <FormSection>
      <FieldPair>
        <TextField
          id={at("role")}
          label="Helps With"
          name="role"
          required
          maxLength={PLAN_LIMITS.name}
          list={at("roles")}
          defaultValue={row?.role ?? ""}
          error={errorFor(errors, at("role"))}
        />
        <TextField
          id={at("name")}
          label="Name"
          name="name"
          required
          maxLength={PLAN_LIMITS.name}
          autoComplete="off"
          defaultValue={row?.name ?? ""}
          error={errorFor(errors, at("name"))}
        />
      </FieldPair>
      <datalist id={at("roles")}>
        {["Venue", "Food", "Hotel", "Equipment", "Parking", "Security"].map((role) => (
          <option key={role} value={role} />
        ))}
      </datalist>
      <TextField
        id={at("organization")}
        label="Organization"
        name="organization"
        maxLength={PLAN_LIMITS.name}
        defaultValue={row?.organization ?? ""}
      />
      <FieldPair>
        <TextField
          id={at("email")}
          label="Email"
          name="email"
          type="email"
          autoComplete="off"
          maxLength={PLAN_LIMITS.name}
          defaultValue={row?.email ?? ""}
          error={errorFor(errors, at("email"))}
        />
        <TextField
          id={at("phone")}
          label="Phone"
          name="phone"
          type="tel"
          autoComplete="off"
          maxLength={PLAN_LIMITS.phone}
          defaultValue={row?.phone ?? ""}
        />
      </FieldPair>
      <NoteField id={at("note")} name="note" value={row?.note} errors={errors} />
    </FormSection>
  );
}

export function MealFields({ row, errors, day }: Of<MealInput> & { day?: string }) {
  const at = idsOf("meal", row);
  return (
    <FormSection>
      <TextField
        id={at("name")}
        label="Meal"
        name="name"
        required
        maxLength={PLAN_LIMITS.name}
        defaultValue={row?.name ?? ""}
        error={errorFor(errors, at("name"))}
      />
      <FieldPair>
        <TextField
          id={at("servedOn")}
          label="Date"
          name="servedOn"
          type="date"
          defaultValue={row ? (row.servedOn ?? "") : (day ?? "")}
        />
        <TextField
          id={at("servedAt")}
          label="Time"
          name="servedAt"
          type="time"
          defaultValue={row?.servedAt ?? ""}
        />
      </FieldPair>
      <FieldPair>
        <TextField
          id={at("headcount")}
          label="Headcount"
          name="headcount"
          type="number"
          inputMode="numeric"
          min={0}
          step={1}
          defaultValue={row?.headcount ?? ""}
          help="Blank counts everyone registered."
        />
        <TextField
          id={at("caterer")}
          label="Caterer"
          name="caterer"
          maxLength={PLAN_LIMITS.name}
          defaultValue={row?.caterer ?? ""}
        />
      </FieldPair>
      <NoteField
        id={at("note")}
        name="note"
        label="Menu and Notes"
        value={row?.note}
        errors={errors}
      />
    </FormSection>
  );
}
