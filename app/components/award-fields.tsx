import { Check, Field, TextField } from "capsomer/react/field";
import { FormSection } from "~/components/form-layout";
import { SortOrderField } from "~/components/sort-order-field";
import { NativeSelect } from "capsomer/react/select-native";
import { errorFor, type FieldError } from "~/lib/field-errors";
import { fromDescription } from "~/lib/award-competition";
import { CATEGORY_LINE_MAX } from "~/lib/data-access/award-types";
import {
  ABSTRACT_FORMAT_LABELS,
  ABSTRACT_FORMATS,
  ABSTRACT_LEVEL_LABELS,
  type AbstractFormat,
  STUDENT_LEVELS,
  type StudentLevel,
} from "~/lib/vocab";

const RICH_HELP = "Takes italics, superscript, and subscript.";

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
    competitionLevel?: StudentLevel | null;
    competitionFormat?: AbstractFormat | null;
    categoryLine?: string | null;
  };
  errors?: FieldError[];
  /** Whether the form carries the Student Award box (the edit form does). */
  student?: boolean;
}) {
  return (
    <FormSection>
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
        <>
          <Check
            name="forStudents"
            defaultChecked={award?.forStudents ?? false}
            label="Student Award"
          />
          <CompetitionFields award={award} />
        </>
      ) : null}
      <SortOrderField
        id="sortOrder"
        defaultValue={award?.sortOrder}
        help="Awards are listed lowest number first."
      />
    </FormSection>
  );
}

// Which presentations compete for the award and the topic line on its certificate. Left alone, they are read from the
// description, and the choices say what that reads.
function CompetitionFields({
  award,
}: {
  award?: {
    description: string | null;
    competitionLevel?: StudentLevel | null;
    competitionFormat?: AbstractFormat | null;
    categoryLine?: string | null;
  };
}) {
  const read = fromDescription(award?.description ?? null);
  const unset = (label: string | null) => ({
    value: "",
    label: `From the Description (${label ?? "none"})`,
  });
  return (
    <>
      <Field label="Student Level Judged" id="competitionLevel">
        <NativeSelect
          id="competitionLevel"
          name="competitionLevel"
          defaultValue={award?.competitionLevel ?? ""}
          options={[
            unset(read.level ? ABSTRACT_LEVEL_LABELS[read.level] : null),
            ...STUDENT_LEVELS.map((level) => ({
              value: level,
              label: ABSTRACT_LEVEL_LABELS[level],
            })),
          ]}
        />
      </Field>
      <Field label="Presentation Judged" id="competitionFormat">
        <NativeSelect
          id="competitionFormat"
          name="competitionFormat"
          defaultValue={award?.competitionFormat ?? ""}
          options={[
            unset(read.format ? ABSTRACT_FORMAT_LABELS[read.format] : null),
            ...ABSTRACT_FORMATS.map((format) => ({
              value: format,
              label: ABSTRACT_FORMAT_LABELS[format],
            })),
          ]}
        />
      </Field>
      <TextField
        id="categoryLine"
        name="categoryLine"
        label="Topic on the Certificate"
        maxLength={CATEGORY_LINE_MAX}
        defaultValue={award?.categoryLine ?? ""}
        placeholder={read.categoryLine ?? undefined}
        help="A topic such as Medical Microbiology: it prints under the award's name, and only that topic's presentations compete for it. Leave it empty to take it from the description. A poster award with none is given in each topic."
      />
    </>
  );
}
