import { IntentForm } from "./intent-form";
import { AttendeeAnswerFields, type AttendeeAnswers } from "./attendee-answer-fields";

export interface AnswersRow extends AttendeeAnswers {
  id: string;
}

/** The answers a registrant may change after registering; never the type, the email or the payment. */
export function RegistrationAnswersForm({ row }: { row: AnswersRow }) {
  return (
    <IntentForm
      intent="answers"
      fields={{ registrationId: row.id }}
      submit="Save answers"
      size="sm"
      gap={4}
    >
      <AttendeeAnswerFields values={row} idSuffix={row.id} />
    </IntentForm>
  );
}
