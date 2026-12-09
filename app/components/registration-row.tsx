import { Form } from "react-router";
import { Stack } from "capsomer/react/stack";
import { Text } from "capsomer/react/text";
import { Pill } from "capsomer/react/status";
import { confirmSubmit } from "capsomer/behavior/confirm-dialog";
import { formatMoney } from "@dustinedwards/site-runtime/money";
import { lineItems } from "~/lib/registration-lines";
import { PAYMENT_STATUS_LABELS, type PaymentStatus } from "~/lib/vocab";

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
          <Form method="post">
            <input type="hidden" name="intent" value="cancel" />
            <input type="hidden" name="registrationId" value={row.id} />
            <button
              type="submit"
              className="cap-btn"
              data-variant="link"
              data-size="sm"
              aria-label={`Cancel the registration of ${row.firstName} ${row.lastName}`}
              onClick={(e) =>
                confirmSubmit(e, {
                  title: `Cancel the registration of ${row.firstName} ${row.lastName}?`,
                  action: "Cancel registration",
                })
              }
            >
              Cancel
            </button>
          </Form>
        )}
      </span>
    </li>
  );
}
