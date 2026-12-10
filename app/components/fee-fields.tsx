import { Field } from "capsomer/react/field";
import { Check, DateTimeField, MoneyField, TextField } from "capsomer/react/field";
import { MEETING_ZONE } from "~/lib/format";
import { SortOrderField } from "~/components/sort-order-field";
import { REGISTRATION_KINDS, REGISTRATION_KIND_LABELS, type RegistrationKind } from "~/lib/vocab";
import { NativeSelect } from "capsomer/react/select-native";

interface Fee {
  kind: RegistrationKind;
  label: string;
  description: string | null;
  amountCents: number;
  earlyAmountCents: number | null;
  earlyUntil: Date | null;
  capacity: number | null;
  sortOrder: number;
  active: boolean;
}

/** The fields of one fee type or add-on, for the add form (no fee) and the edit form. */
export function FeeFields({ fee }: { fee?: Fee }) {
  return (
    <>
      <div className="cap-grid" data-cols="2">
        <Field label="Kind">
          <NativeSelect
            id="kind"
            name="kind"
            defaultValue={fee?.kind ?? "attendance"}
            options={REGISTRATION_KINDS.map((kind) => ({
              value: kind,
              label: REGISTRATION_KIND_LABELS[kind],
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
          placeholder="Presenting student"
        />
      </div>
      <TextField
        id="description"
        label="Note Under the Name"
        name="description"
        type="text"
        defaultValue={fee?.description ?? ""}
      />
      <div className="cap-grid" data-cols="3">
        <MoneyField
          id="fee"
          name="fee"
          label="Price"
          required
          defaultCents={fee?.amountCents}
          placeholder="45.00"
        />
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
      </div>
      <div className="cap-grid" data-cols="3">
        <TextField
          id="capacity"
          label="Limit on Places"
          placeholder="No limit"
          name="capacity"
          type="number"
          min={1}
          defaultValue={fee?.capacity ?? ""}
        />
        <SortOrderField id="sortOrder" defaultValue={fee?.sortOrder} label="Sort Order" />
      </div>
      <Check
        name="active"
        defaultChecked={fee?.active ?? true}
        label="Offered on the Registration Form"
      />
    </>
  );
}
