import { Stack } from "capsomer/react/stack";
import { Text } from "capsomer/react/text";
import { Pill } from "capsomer/react/status";
import { formatMoney } from "@dustinedwards/site-runtime/money";
import { lineItems } from "~/lib/registration-lines";
import { PAYMENT_STATUS_LABELS, type PaymentStatus } from "~/lib/vocab";
import { ConfirmForm } from "~/components/confirm-form";

const PAYMENT_TONES = { unpaid: "warn", paid: "ok", refunded: "info", waived: "ok" } as const;

export interface RegistrationRowData {
  id: string;
  firstName: string;
  lastName: string;
  categoryLabel: string;
  totalCents: number;
  currency: string;
  paymentStatus: PaymentStatus;
  items: Array<{ label: string; quantity: number; amountCents: number }>;
}

/** One registration in "Your registrations": what it pays for, its total, its payment, and Cancel until it is paid. */
export function RegistrationRow({ row }: { row: RegistrationRowData }) {
  return (
    <li className="cap-spread row-pad">
      <Stack gap={1}>
        <strong>
          {row.firstName} {row.lastName}
        </strong>
        <ul
          className="plain-lines"
          aria-label={`What ${row.firstName} ${row.lastName} is paying for`}
        >
          {lineItems(row).map((line) => (
            <li key={line.label}>
              <Text as="span" size="small" tone="muted">
                {line.label}{" "}
                <span className="tabular">{formatMoney(line.cents, row.currency)}</span>
              </Text>
            </li>
          ))}
        </ul>
      </Stack>
      <span className="cap-cluster">
        <span className="tabular">{formatMoney(row.totalCents, row.currency)}</span>
        <Pill tone={PAYMENT_TONES[row.paymentStatus]}>
          {PAYMENT_STATUS_LABELS[row.paymentStatus]}
        </Pill>
        {row.paymentStatus === "paid" ? null : (
          <ConfirmForm
            intent="cancel"
            fields={{ registrationId: row.id }}
            confirm={{
              title: `Cancel the registration of ${row.firstName} ${row.lastName}?`,
              action: "Cancel registration",
              cancelLabel: "Keep registration",
            }}
            label={`Cancel the registration of ${row.firstName} ${row.lastName}`}
          >
            Cancel
          </ConfirmForm>
        )}
      </span>
    </li>
  );
}
