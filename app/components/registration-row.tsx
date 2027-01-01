import type { ComponentProps } from "react";
import { Stack } from "capsomer/react/stack";
import { Text } from "capsomer/react/text";
import { Pill } from "capsomer/react/status";
import { formatMoney } from "@dustinedwards/site-runtime/money";
import { lineItems } from "~/lib/registration-lines";
import { PAYMENT_STATUS_LABELS, type PaymentStatus } from "~/lib/vocab";
import { ButtonLink } from "capsomer/react/link";
import { ConfirmForm } from "~/components/confirm-form";
import { dueCentsOf } from "~/lib/registration-money";

const PAYMENT_TONES = { unpaid: "warn", paid: "ok", refunded: "info", waived: "ok" } as const;

export interface RegistrationRowData {
  id: string;
  firstName: string;
  lastName: string;
  categoryLabel: string;
  totalCents: number;
  currency: string;
  paymentStatus: PaymentStatus;
  balanceCents: number | null;
  items: Array<{ label: string; quantity: number; amountCents: number }>;
}

/** One registration in "Your registrations": what it pays for, its total, its payment, and Cancel Registration until it is paid. */
export function RegistrationRow({
  row,
  changeable = false,
}: {
  row: RegistrationRowData;
  /** Whether registration is open, so the registrant may change or cancel it. */
  changeable?: boolean;
}) {
  const balance = dueCentsOf(row);
  return (
    <li className="cap-spread row-pad">
      <Stack gap={1}>
        <strong>
          {row.firstName} {row.lastName}
        </strong>
        <ul
          className="plain-lines"
          aria-label={`What ${row.firstName} ${row.lastName} Is Paying for`}
        >
          {lineItems(row).map((line, index) => (
            <li key={`${index}-${line.label}`}>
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
        <Pill tone={balance > 0 ? "warn" : PAYMENT_TONES[row.paymentStatus]}>
          {PAYMENT_STATUS_LABELS[row.paymentStatus]}
          {balance > 0 && balance !== row.totalCents
            ? `, ${formatMoney(balance, row.currency)} due`
            : ""}
        </Pill>
        {changeable ? (
          <ButtonLink to={`/my/registrations/${row.id}/change`} size="sm">
            Change Registration
            <span className="cap-sr-only">
              {" "}
              for {row.firstName} {row.lastName}
            </span>
          </ButtonLink>
        ) : null}
        {!changeable || row.paymentStatus === "paid" ? null : (
          <CancelRegistration id={row.id} name={`${row.firstName} ${row.lastName}`} />
        )}
      </span>
    </li>
  );
}

/** Cancel one registration, after asking. The registration page's action does it, whichever page shows the button. */
export function CancelRegistration({
  id,
  name,
  ...post
}: {
  id: string;
  name: string;
} & Pick<ComponentProps<typeof ConfirmForm>, "action" | "fetcher" | "variant">) {
  return (
    <ConfirmForm
      intent="cancel"
      fields={{ registrationId: id }}
      confirm={{
        title: `Cancel the registration of ${name}?`,
        action: "Cancel Registration",
        cancelLabel: "Keep Registration",
      }}
      label={`Cancel Registration of ${name}`}
      {...post}
    >
      Cancel Registration
    </ConfirmForm>
  );
}

/** A registration another account made for this account's own address: read-only, with who made it. */
export function AttendeeRow({
  row,
}: {
  row: {
    id: string;
    categoryLabel: string;
    paymentStatus: PaymentStatus;
    registrantName: string | null;
  };
}) {
  return (
    <li className="cap-spread row-pad">
      <Stack gap={1}>
        <strong>{row.categoryLabel}</strong>
        <Text as="span" size="small" tone="muted">
          Registered for you by {row.registrantName ?? "another account"}. They pay for it and can
          change or cancel it.
        </Text>
      </Stack>
      <Pill tone={PAYMENT_TONES[row.paymentStatus]}>
        {PAYMENT_STATUS_LABELS[row.paymentStatus]}
      </Pill>
    </li>
  );
}
