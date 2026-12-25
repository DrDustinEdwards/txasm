import { Check, TextField } from "capsomer/react/field";
import { ATTENDEE_LIMITS } from "~/lib/vocab";

export interface AttendeeAnswers {
  institution: string | null;
  badgeName: string | null;
  dietary: string | null;
  accessNeeds: string | null;
  emergencyContact: string | null;
  photoOk: boolean;
}

/** The questions every attendee answers, written once: the registration form asks them, and My Registrations lets the
 * registrant change them. `idSuffix` keeps ids apart where several forms share a page. */
export function AttendeeAnswerFields({
  values,
  idSuffix = "",
}: {
  values: Partial<AttendeeAnswers> | null;
  idSuffix?: string;
}) {
  const id = (name: string) => (idSuffix ? `${name}-${idSuffix}` : name);
  return (
    <>
      <div className="cap-grid" data-cols="2">
        <TextField
          id={id("institution")}
          name="institution"
          label="Institution"
          autoComplete="organization"
          maxLength={ATTENDEE_LIMITS.institution}
          defaultValue={values?.institution ?? ""}
        />
        <TextField
          id={id("badgeName")}
          name="badgeName"
          label="Name on Badge, if Different"
          maxLength={ATTENDEE_LIMITS.badgeName}
          defaultValue={values?.badgeName ?? ""}
        />
        <TextField
          id={id("dietary")}
          name="dietary"
          label="Dietary Needs"
          maxLength={ATTENDEE_LIMITS.dietary}
          defaultValue={values?.dietary ?? ""}
        />
        <TextField
          id={id("accessNeeds")}
          name="accessNeeds"
          label="Access Needs"
          maxLength={ATTENDEE_LIMITS.accessNeeds}
          defaultValue={values?.accessNeeds ?? ""}
        />
      </div>
      <TextField
        id={id("emergencyContact")}
        name="emergencyContact"
        label="Emergency Contact"
        help="A name and a phone number."
        maxLength={ATTENDEE_LIMITS.emergencyContact}
        defaultValue={values?.emergencyContact ?? ""}
      />
      <Check
        id={id("photoOk")}
        name="photoOk"
        defaultChecked={values?.photoOk ?? false}
        label="The branch may use photos of this person taken at the meeting."
      />
    </>
  );
}
