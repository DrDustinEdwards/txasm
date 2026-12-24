import { Field } from "capsomer/react/field";
import { NativeSelect } from "capsomer/react/select-native";
import { INVITATION_LABELS, INVITATIONS, type Invitation } from "~/lib/vocab";

/** Where a speaker's or a moderator's invitation stands. */
export function InvitationField({
  id,
  name,
  label,
  value,
}: {
  id: string;
  name: string;
  label: string;
  value: Invitation | null | undefined;
}) {
  return (
    <Field
      label={label}
      id={id}
      help="An invited or declined person is left off the public program. A changed name starts again at Invited."
    >
      <NativeSelect
        id={id}
        name={name}
        defaultValue={value ?? ""}
        options={[
          { value: "", label: "None Set" },
          ...INVITATIONS.map((status) => ({ value: status, label: INVITATION_LABELS[status] })),
        ]}
      />
    </Field>
  );
}
