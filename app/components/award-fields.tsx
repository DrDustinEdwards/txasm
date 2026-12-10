import { Check, Field, TextField } from "capsomer/react/field";
import { FormSection } from "~/components/form-layout";
import { SortOrderField } from "~/components/sort-order-field";
import { errorFor, type FieldError } from "~/lib/field-errors";

const RICH_HELP = "Takes italics, superscript and subscript.";

/** An award's fields: the same to add an award and to edit one. */
export function AwardFields({
  award,
  errors = [],
  student = false,
}: {
  award?: {
    name: string;
    slug: string;
    namesakeBio: string | null;
    description: string | null;
    sortOrder: number;
    forStudents?: boolean;
  };
  errors?: FieldError[];
  /** Whether the form carries the Student Award box (the edit form does). */
  student?: boolean;
}) {
  return (
    <FormSection title="Award">
      <TextField
        id="name"
        label="Name"
        name="name"
        required
        defaultValue={award?.name ?? ""}
        error={errorFor(errors, "name")}
      />
      <TextField
        id="slug"
        label="Slug"
        name="slug"
        defaultValue={award?.slug ?? ""}
        help="The last part of the award's web address. Leave it blank to make it from the name."
      />
      <Field label="Namesake Bio" id="namesakeBio" help={RICH_HELP}>
        <textarea
          id="namesakeBio"
          name="namesakeBio"
          rows={3}
          defaultValue={award?.namesakeBio ?? ""}
          className="cap-input"
        />
      </Field>
      <Field label="Description" id="description" help={RICH_HELP}>
        <textarea
          id="description"
          name="description"
          rows={2}
          defaultValue={award?.description ?? ""}
          className="cap-input"
        />
      </Field>
      {student ? (
        <Check
          name="forStudents"
          defaultChecked={award?.forStudents ?? false}
          label="Student Award"
        />
      ) : null}
      <SortOrderField
        id="sortOrder"
        defaultValue={award?.sortOrder}
        help="Awards are listed lowest number first."
      />
    </FormSection>
  );
}
