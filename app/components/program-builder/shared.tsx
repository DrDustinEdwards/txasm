import { Field } from "capsomer/react/field";
import type { DataAccess, ProgramItemKind } from "~/lib/data-access";
import { PROGRAM_ITEM_KINDS, programKindLabel } from "~/lib/vocab";
import { NativeSelect } from "capsomer/react/select-native";

export type SpeakerOption = Pick<
  Awaited<ReturnType<DataAccess["invitedSpeakers"]["listForEdition"]>>[number],
  "id" | "name" | "role" | "talkTitle"
>;

export function KindSelect({
  id,
  defaultValue,
  label = "Kind",
}: {
  id: string;
  defaultValue: ProgramItemKind;
  label?: string;
}) {
  return (
    <Field label={label}>
      <NativeSelect
        id={id}
        name="kind"
        defaultValue={defaultValue}
        options={PROGRAM_ITEM_KINDS.map((kind) => ({ value: kind, label: programKindLabel(kind) }))}
      />
    </Field>
  );
}
