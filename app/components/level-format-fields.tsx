import { Field } from "capsomer/react/field";
import { NativeSelect } from "capsomer/react/select-native";
import {
  ABSTRACT_FORMATS,
  ABSTRACT_FORMAT_LABELS,
  ABSTRACT_LEVELS,
  ABSTRACT_LEVEL_LABELS,
} from "~/lib/vocab";

function SelectField<T extends string>({
  name,
  label,
  all,
  values,
  labels,
  value,
}: {
  name: string;
  label: string;
  all: string;
  values: readonly T[];
  labels: Record<T, string>;
  value?: string;
}) {
  return (
    <Field label={label} id={name}>
      <NativeSelect
        name={name}
        defaultValue={value}
        options={[
          { value: "", label: all },
          ...values.map((v) => ({ value: v, label: labels[v] })),
        ]}
      />
    </Field>
  );
}

export function LevelFormatFields({ level, format }: { level?: string; format?: string }) {
  return (
    <>
      <SelectField
        name="level"
        label="Level"
        all="All levels"
        values={ABSTRACT_LEVELS}
        labels={ABSTRACT_LEVEL_LABELS}
        value={level}
      />
      <SelectField
        name="format"
        label="Format"
        all="All formats"
        values={ABSTRACT_FORMATS}
        labels={ABSTRACT_FORMAT_LABELS}
        value={format}
      />
    </>
  );
}
