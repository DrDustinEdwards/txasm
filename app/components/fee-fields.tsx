import { Check, DateTimeField, MoneyField, TextField } from "capsomer/react/field";
import { MEETING_ZONE } from "~/lib/format";
import { Stack } from "capsomer/react/stack";
import { SortOrderField } from "~/components/sort-order-field";
import { REGISTRATION_KINDS, REGISTRATION_KIND_LABELS, type RegistrationKind } from "~/lib/vocab";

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
        <Stack gap={2}>
          <label htmlFor="kind" className="cap-field-label">
            Kind
          </label>
          <select
            id="kind"
            name="kind"
            defaultValue={fee?.kind ?? "attendance"}
            className="cap-select"
          >
            {REGISTRATION_KINDS.map((kind) => (
              <option key={kind} value={kind}>
                {REGISTRATION_KIND_LABELS[kind]}
              </option>
            ))}
          </select>
        </Stack>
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
        label="Note under the name"
        help="What it includes, or who it is for."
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
          label="Early price"
          defaultCents={fee?.earlyAmountCents ?? undefined}
        />
        <DateTimeField
          timeZone={MEETING_ZONE}
          id="earlyUntil"
          name="earlyUntil"
          label="Early price ends"
          defaultDate={fee?.earlyUntil ?? null}
        />
      </div>
      <div className="cap-grid" data-cols="3">
        <TextField
          id="capacity"
          label="Limit on places"
          placeholder="No limit"
          name="capacity"
          type="number"
          min={1}
          defaultValue={fee?.capacity ?? ""}
        />
        <SortOrderField id="sortOrder" defaultValue={fee?.sortOrder} label="Position in the list" />
      </div>
      <Check
        name="active"
        defaultChecked={fee?.active ?? true}
        label="Offered on the registration form"
      />
    </>
  );
}
