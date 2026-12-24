import type { ReactNode } from "react";
import { Field, MoneyField, TextField } from "capsomer/react/field";
import { NativeSelect } from "capsomer/react/select-native";
import { FieldPair, FormSection } from "~/components/form-layout";
import { errorFor, type FieldError } from "~/lib/field-errors";
import { PLAN_AREA_LABELS, PLAN_AREAS, PLAN_PAGES } from "~/lib/planning";
import type { ContactInput, LineInput, MealInput, TaskInput } from "~/lib/data-access/planning";

// The fields of each thing in a plan, the same in its Add panel (no row: ids end in -new) and under its row.
type Of<T> = { row?: T & { id: string }; errors: FieldError[] };

/** A few lines of plain text. */
export function NoteField({
  id,
  name,
  label = "Notes",
  value,
  help,
  rows = 2,
}: {
  id: string;
  name: string;
  label?: string;
  value: string | null | undefined;
  help?: ReactNode;
  rows?: number;
}) {
  return (
    <Field label={label} id={id} help={help}>
      <textarea id={id} name={name} rows={rows} defaultValue={value ?? ""} className="cap-input" />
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

export function TaskFields({ row, errors }: Of<TaskInput>) {
  const at = (name: string) => `${name}-${row?.id ?? "new"}`;
  return (
    <FormSection>
      <TextField
        id={at("title")}
        label="Task"
        name="title"
        required
        maxLength={200}
        defaultValue={row?.title ?? ""}
        error={errorFor(errors, at("title"))}
      />
      <FieldPair>
        <TextField
          id={at("owner")}
          label="Owner"
          name="owner"
          list={OWNERS}
          maxLength={200}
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
      <NoteField id={at("note")} name="note" value={row?.note} />
    </FormSection>
  );
}

export function LineFields({ row, errors }: Of<LineInput>) {
  const at = (name: string) => `${name}-${row?.id ?? "new"}`;
  return (
    <FormSection>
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
        id={at("label")}
        label="Line"
        name="label"
        required
        maxLength={200}
        defaultValue={row?.label ?? ""}
        error={errorFor(errors, at("label"))}
      />
      <FieldPair>
        <MoneyField
          id={at("expected")}
          name="expected"
          label="Expected"
          defaultCents={row?.expectedCents}
          error={errorFor(errors, at("expected"))}
        />
        <MoneyField
          id={at("actual")}
          name="actual"
          label="Actual"
          defaultCents={row?.actualCents}
          error={errorFor(errors, at("actual"))}
        />
      </FieldPair>
      <NoteField id={at("note")} name="note" value={row?.note} />
    </FormSection>
  );
}

export function ContactFields({ row, errors }: Of<ContactInput>) {
  const at = (name: string) => `${name}-${row?.id ?? "new"}`;
  return (
    <FormSection>
      <FieldPair>
        <TextField
          id={at("role")}
          label="Helps With"
          name="role"
          required
          maxLength={200}
          list={`roles-${row?.id ?? "new"}`}
          defaultValue={row?.role ?? ""}
          error={errorFor(errors, at("role"))}
        />
        <TextField
          id={at("name")}
          label="Name"
          name="name"
          required
          maxLength={200}
          autoComplete="off"
          defaultValue={row?.name ?? ""}
          error={errorFor(errors, at("name"))}
        />
      </FieldPair>
      <datalist id={`roles-${row?.id ?? "new"}`}>
        {["Venue", "Food", "Hotel", "Equipment", "Parking", "Security"].map((role) => (
          <option key={role} value={role} />
        ))}
      </datalist>
      <TextField
        id={at("organization")}
        label="Organization"
        name="organization"
        maxLength={200}
        defaultValue={row?.organization ?? ""}
      />
      <FieldPair>
        <TextField
          id={at("email")}
          label="Email"
          name="email"
          type="email"
          autoComplete="off"
          defaultValue={row?.email ?? ""}
        />
        <TextField
          id={at("phone")}
          label="Phone"
          name="phone"
          type="tel"
          autoComplete="off"
          maxLength={40}
          defaultValue={row?.phone ?? ""}
        />
      </FieldPair>
      <NoteField id={at("note")} name="note" value={row?.note} />
    </FormSection>
  );
}

export function MealFields({ row, errors, day }: Of<MealInput> & { day?: string }) {
  const at = (name: string) => `${name}-${row?.id ?? "new"}`;
  return (
    <FormSection>
      <TextField
        id={at("name")}
        label="Meal"
        name="name"
        required
        maxLength={200}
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
          maxLength={200}
          defaultValue={row?.caterer ?? ""}
        />
      </FieldPair>
      <NoteField id={at("note")} name="note" label="Menu and Notes" value={row?.note} />
    </FormSection>
  );
}
