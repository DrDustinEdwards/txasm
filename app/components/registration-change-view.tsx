import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { Banner } from "capsomer/react/banner";
import { ButtonLink } from "capsomer/react/link";
import { fieldErrorsOf } from "~/lib/field-errors";
import { FormErrors } from "~/components/form-errors";
import {
  RegistrationChangeForm,
  type ChangeRecord,
  type ChangeRegistration,
  type ChangeFee,
} from "~/components/registration-change-form";
import type { ComponentProps } from "react";

type Form = ComponentProps<typeof RegistrationChangeForm>;

/** What a change action answers with: a review to confirm, a done mark, or the values to put back in the form. */
export interface ChangeActionData {
  review?: Form["review"];
  changed?: true;
  values?: Form["typed"];
  ok?: string;
  fieldErrors?: unknown;
  error?: string;
}

/** The body of the change page, the same for a registrant and for an organizer: messages, then the form. */
export function RegistrationChangeView({
  actionData,
  blocked,
  options,
  history,
  backTo,
  controlPasses,
}: {
  actionData: ChangeActionData | undefined;
  blocked: string | null;
  options: {
    registration: ChangeRegistration;
    fees: ChangeFee[];
    by: "organizer" | "registrant";
  } | null;
  history: ChangeRecord[];
  backTo: string;
  controlPasses: boolean;
}) {
  const status = useActionStatus(actionData);
  const errors = fieldErrorsOf(actionData);
  return (
    <>
      <FormErrors errors={errors} post={actionData} />
      <FormStatus status={status} />
      {blocked ? (
        <>
          <Banner tone="warn">{blocked}</Banner>
          <div>
            <ButtonLink to={backTo}>Back</ButtonLink>
          </div>
        </>
      ) : null}
      {options ? (
        <RegistrationChangeForm
          registration={options.registration}
          fees={options.fees}
          review={actionData?.review && !actionData.changed ? actionData.review : null}
          errors={errors}
          typed={actionData?.values ?? null}
          history={history}
          backTo={backTo}
          controlPasses={controlPasses}
          canAdjust={options.by === "organizer"}
        />
      ) : null}
    </>
  );
}
