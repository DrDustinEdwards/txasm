import { Form, useNavigation } from "react-router";
import { Stack } from "capsomer/react/stack";
import { Check, TextField } from "capsomer/react/field";

export interface AnswersRow {
  id: string;
  institution: string | null;
  badgeName: string | null;
  dietary: string | null;
  accessNeeds: string | null;
  emergencyContact: string | null;
  photoOk: boolean;
}

/** The answers a registrant may change after registering; never the type, the email or the payment. */
export function RegistrationAnswersForm({ row }: { row: AnswersRow }) {
  const submitting = useNavigation().state === "submitting";
  const id = (name: string) => `${name}-${row.id}`;
  return (
    <Stack as={Form} method="post" noValidate gap={4}>
      <input type="hidden" name="intent" value="answers" />
      <input type="hidden" name="registrationId" value={row.id} />
      <div className="cap-grid" data-cols="2">
        <TextField
          id={id("institution")}
          name="institution"
          label="Institution"
          defaultValue={row.institution ?? ""}
        />
        <TextField
          id={id("badgeName")}
          name="badgeName"
          label="Name on badge, if different"
          defaultValue={row.badgeName ?? ""}
        />
        <TextField
          id={id("dietary")}
          name="dietary"
          label="Dietary needs"
          defaultValue={row.dietary ?? ""}
        />
        <TextField
          id={id("accessNeeds")}
          name="accessNeeds"
          label="Access needs"
          defaultValue={row.accessNeeds ?? ""}
        />
      </div>
      <TextField
        id={id("emergencyContact")}
        name="emergencyContact"
        label="Emergency contact"
        help="A name and a phone number."
        defaultValue={row.emergencyContact ?? ""}
      />
      <Check
        id={id("photoOk")}
        name="photoOk"
        defaultChecked={row.photoOk}
        label="The branch may use photos of me taken at the meeting."
      />
      <div>
        <button
          type="submit"
          disabled={submitting}
          className="cap-btn"
          data-variant="primary"
          data-size="sm"
        >
          Save answers
        </button>
      </div>
    </Stack>
  );
}
