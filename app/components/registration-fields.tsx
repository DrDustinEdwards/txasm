import "capsomer/plan-choice.css";
import { PlanChoice } from "capsomer/react/price-card";
import { FieldSet, TextField } from "capsomer/react/field";
import { Stack } from "capsomer/react/stack";
import { formatMoney } from "@dustinedwards/site-runtime/money";
import { AddonList } from "~/components/addon-list";
import { AttendeeAnswerFields } from "~/components/attendee-answer-fields";
import type { RegistrationInput } from "~/lib/data-access/registrations";
import { formatDeadline } from "~/lib/format";
import { ATTENDEE_LIMITS } from "~/lib/vocab";

interface OpenFee {
  id: string;
  kind: "attendance" | "addon";
  label: string;
  description: string | null;
  currency: string;
  priceCents: number;
  amountCents: number;
  earlyUntil: Date | null;
  full: boolean;
}

/** The fields of one registration: the public form asks them, and an organizer adding a walk-in fills the same ones. */
export function RegistrationFields({
  fees,
  typed,
  error,
  prefill,
}: {
  fees: OpenFee[];
  /** What was typed in a refused form, so it is not lost. */
  typed: RegistrationInput | null;
  error: (id: string) => string | undefined;
  /** Who the form starts filled in for; null starts it empty. */
  prefill: { firstName: string; lastName: string; email: string } | null;
}) {
  const types = fees.filter((fee) => fee.kind === "attendance");
  const starts = (name: "firstName" | "lastName" | "email") =>
    typed ? typed[name] : (prefill?.[name] ?? "");
  return (
    <>
      <PlanChoice
        required
        id="categoryId"
        name="categoryId"
        legend="Registration type (required)"
        error={error("categoryId")}
        className="fee-list"
        defaultValue={typed?.categoryId || undefined}
        options={types.map((fee) => {
          const early = fee.priceCents !== fee.amountCents && fee.earlyUntil;
          return {
            value: fee.id,
            name: fee.label,
            price: fee.full ? "Full" : formatMoney(fee.priceCents, fee.currency),
            disabled: fee.full,
            note:
              [
                fee.full ? "No places are left for this type." : null,
                early && fee.earlyUntil
                  ? `Early price until ${formatDeadline(fee.earlyUntil)}, then ${formatMoney(fee.amountCents, fee.currency)}.`
                  : null,
                fee.description,
              ]
                .filter(Boolean)
                .join(" ") || undefined,
          };
        })}
      />

      <AddonList
        addons={fees.filter((fee) => fee.kind === "addon")}
        quantities={typed?.addons}
        error={error}
      />

      <FieldSet legend="Who Is Attending">
        <Stack gap={4}>
          <div className="cap-grid" data-cols="2">
            <TextField
              id="firstName"
              error={error("firstName")}
              name="firstName"
              label="First name"
              type="text"
              required
              autoComplete={prefill ? "given-name" : "off"}
              maxLength={ATTENDEE_LIMITS.firstName}
              defaultValue={starts("firstName")}
            />
            <TextField
              id="lastName"
              error={error("lastName")}
              name="lastName"
              label="Last name"
              type="text"
              required
              autoComplete={prefill ? "family-name" : "off"}
              maxLength={ATTENDEE_LIMITS.lastName}
              defaultValue={starts("lastName")}
            />
          </div>
          <TextField
            id="email"
            error={error("email")}
            name="email"
            label="Email"
            type="email"
            required
            maxLength={ATTENDEE_LIMITS.email}
            defaultValue={starts("email")}
          />
          <AttendeeAnswerFields values={typed} />
        </Stack>
      </FieldSet>
    </>
  );
}
