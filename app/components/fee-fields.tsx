import { Field } from "capsomer/react/field";
import { Text } from "capsomer/react/text";
import { Check, DateTimeField, MoneyField, TextField } from "capsomer/react/field";
import { MEETING_ZONE, MEETING_ZONE_NAME } from "~/lib/format";
import { FieldPair, FormSection } from "~/components/form-layout";
import { errorFor, type FieldError } from "~/lib/field-errors";
import { SortOrderField } from "~/components/sort-order-field";
import { FEE_TYPES, FEE_TYPE_LABELS, feeType, type RegistrationKind } from "~/lib/fee-types";
import { NativeSelect } from "capsomer/react/select-native";

interface Fee {
  kind: RegistrationKind;
  sponsor?: boolean;
  label: string;
  description: string | null;
  amountCents: number;
  earlyAmountCents: number | null;
  earlyUntil: Date | null;
  capacity: number | null;
  sortOrder: number;
  active: boolean;
  realPayment?: boolean;
}

/** The fields of one fee type or add-on, for the add page (no fee) and the edit page: a section each for what it is, what it costs and who can have it. */
export function FeeFields({
  fee,
  errors = [],
  allowReal = false,
}: {
  fee?: Fee;
  errors?: FieldError[];
  allowReal?: boolean;
}) {
  return (
    <>
      <FormSection title="Fee">
        <Field label="Kind" id="kind">
          <NativeSelect
            id="kind"
            name="kind"
            defaultValue={fee ? feeType(fee) : "attendance"}
            options={FEE_TYPES.map((kind) => ({
              value: kind,
              label: FEE_TYPE_LABELS[kind],
            }))}
          />
        </Field>
        <TextField
          id="label"
          label="Name"
          name="label"
          type="text"
          required
          defaultValue={fee?.label}
          error={errorFor(errors, "label")}
        />
        <TextField
          id="description"
          label="Note Under the Name"
          name="description"
          type="text"
          defaultValue={fee?.description ?? ""}
        />
      </FormSection>
      <FormSection title="Price" help={`Early price times are ${MEETING_ZONE_NAME}.`}>
        <MoneyField
          id="fee"
          name="fee"
          label="Price"
          required
          defaultCents={fee?.amountCents}
          error={errorFor(errors, "fee")}
        />
        <FieldPair>
          <MoneyField
            id="earlyFee"
            name="earlyFee"
            label="Early Price"
            defaultCents={fee?.earlyAmountCents ?? undefined}
          />
          <DateTimeField
            timeZone={MEETING_ZONE}
            id="earlyUntil"
            name="earlyUntil"
            label="Early Price Ends"
            defaultDate={fee?.earlyUntil ?? null}
          />
        </FieldPair>
      </FormSection>
      <FormSection title="Places and Order">
        <TextField
          id="capacity"
          label="Limit on Places"
          name="capacity"
          type="number"
          min={1}
          defaultValue={fee?.capacity ?? ""}
          help="Leave blank for no limit."
        />
        <Check
          name="active"
          defaultChecked={fee?.active ?? true}
          label="Offered on the Registration Form"
        />
        <SortOrderField
          id="sortOrder"
          defaultValue={fee?.sortOrder}
          help="Fees are listed lowest number first."
        />
      </FormSection>
      {allowReal ? (
        <FormSection title="Payment">
          <input type="hidden" name="realPaymentShown" value="1" />
          <Check
            name="realPayment"
            defaultChecked={fee?.realPayment ?? false}
            label="Charge for Real Through PayPal"
          />
          <Text size="small" tone="muted">
            Real money moves. A registration with this fee goes through PayPal as in a real meeting,
            and the payment is kept out of the real meetings' records. Every other fee of this test
            meeting is paid with a Test Payment.
          </Text>
        </FormSection>
      ) : null}
    </>
  );
}
