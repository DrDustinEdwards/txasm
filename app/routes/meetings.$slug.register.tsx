import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { Text, Title } from "capsomer/react/text";
import { Stack } from "capsomer/react/stack";
import { Form, redirect, useActionData, useNavigation } from "react-router";
import { Banner } from "capsomer/react/banner";
import { Panel } from "capsomer/react/panel";
import { Check, FieldSet, TextField } from "capsomer/react/field";
import { TypeChoice } from "~/components/registration-type-choice";
import { FormErrors } from "~/components/form-errors";
import { errorFor, fieldErrorsOf } from "~/lib/field-errors";
import { Pill } from "capsomer/react/status";
import { Empty } from "capsomer/react/empty";
import type { Route } from "./+types/meetings.$slug.register";
import { pageTitle } from "~/lib/site-meta";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { formatMoney } from "@dustinedwards/site-runtime/money";
import { readForm } from "@dustinedwards/site-runtime/body";
import { requireActor } from "~/lib/auth.server";
import { overLimit, RATES, TOO_MANY } from "~/lib/rate-limits.server";
import { orNotFound, getDataAccess, registrationWindow } from "~/lib/data-access";
import { DATE_MEDIUM, DATE_TIME } from "~/lib/format";
import { formError, FORM_LIMIT } from "~/lib/form.server";
import { lineItems } from "~/lib/registration-lines";
import { parseRegistration } from "~/lib/registration-form.server";
import { formatDate } from "capsomer/behavior/time";
import { confirmSubmit } from "capsomer/behavior/confirm-dialog";
import { PAYMENT_STATUS_LABELS } from "~/lib/vocab";
import { registrationClosedLine, registrationDateLine } from "~/lib/window-notices";
import {
  PAYMENT_OUTCOMES,
  type PaymentOutcome,
  paymentProvider,
  startCheckout,
} from "~/lib/payments/checkout.server";

export const handle = { hydrate: true };

const PAYMENT_NOTICES: Record<PaymentOutcome, { tone: "info" | "warn"; text: string }> = {
  paid: { tone: "info", text: "Payment received. Thank you." },
  pending: {
    tone: "info",
    text: "Your payment is being processed. This page will show it as paid once it clears.",
  },
  failed: { tone: "warn", text: "The payment did not go through. Nothing was charged." },
  stale: {
    tone: "warn",
    text: "Your registrations changed after that payment was started, so nothing was charged. Pay again for the current total.",
  },
  canceled: { tone: "info", text: "Payment canceled. Nothing was charged." },
};

const PAYMENT_TONES = { unpaid: "warn", paid: "ok", refunded: "info", waived: "ok" } as const;

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Register"));
}

export async function loader({ request, context, params }: Route.LoaderArgs) {
  const { user, actor } = await requireActor(request);
  const { env } = context.get(cloudflareContext);
  const da = getDataAccess(env);
  const edition = await orNotFound(da.editions.getForMember(actor, params.slug));
  const outcome = new URL(request.url).searchParams.get("payment");
  const [openFees, mine] = await Promise.all([
    da.registrationCategories.listOpen(edition.id),
    da.registrations.listMine(actor, edition.id),
  ]);
  // A fee with no places left stays listed, marked full, so nobody picks it and meets the error.
  const fees = await Promise.all(
    openFees.map(async (fee) => ({
      ...fee,
      full: fee.capacity !== null && (await da.registrations.taken(fee)) >= fee.capacity,
    })),
  );
  const [firstName = "", ...rest] = (user.name ?? "").split(" ");
  return {
    edition: {
      name: edition.name,
      status: edition.status,
      paymentInstructions: edition.paymentInstructions,
      meetingStartsAt: edition.meetingStartsAt,
      venueName: edition.venueName,
      city: edition.city,
      registrationOpensAt: edition.registrationOpensAt,
      registrationClosesAt: edition.registrationClosesAt,
    },
    window: registrationWindow(edition),
    fees,
    mine: mine.filter((row) => row.status === "active"),
    me: { firstName, lastName: rest.join(" "), email: user.email },
    // The provider's name while online payment is set up, else null and organizers record payments by hand.
    payWith: paymentProvider(env)?.label ?? null,
    paymentNotice: PAYMENT_OUTCOMES.find((known) => known === outcome) ?? null,
  };
}

export async function action({ request, context, params }: Route.ActionArgs) {
  const { actor } = await requireActor(request);
  const da = getDataAccess(context.get(cloudflareContext).env);
  const edition = await orNotFound(da.editions.getForMember(actor, params.slug));
  const form = await readForm(request, FORM_LIMIT);
  const { env } = context.get(cloudflareContext);
  const paying = form.get("intent") === "pay";
  if (
    await overLimit(
      env,
      `${paying ? "pay" : "register"}:${actor.userId}`,
      RATES[paying ? "pay" : "register"],
    )
  ) {
    return { error: TOO_MANY };
  }
  try {
    if (paying) {
      const provider = paymentProvider(env);
      if (!provider) return { error: "Online payment is not available. An organizer records it." };
      const started = await startCheckout(da, provider, actor, edition, env.BETTER_AUTH_URL);
      return "url" in started ? redirect(started.url) : started;
    }
    if (form.get("intent") === "cancel") {
      await da.registrations.cancelMine(actor, String(form.get("registrationId") ?? ""));
      return { ok: "Registration canceled." };
    }
    const input = parseRegistration(form);
    try {
      await da.registrations.register(actor, edition.id, input);
    } catch (error) {
      // A refused form comes back with what was typed, so nothing has to be entered again.
      return { ...formError(error), values: input };
    }
    return { ok: `${input.firstName} ${input.lastName} is registered.` };
  } catch (error) {
    return formError(error);
  }
}

export default function Register({ loaderData }: Route.ComponentProps) {
  const { edition, window, fees, mine, me, payWith, paymentNotice } = loaderData;
  const actionData = useActionData<typeof action>();
  const status = useActionStatus(actionData);
  const errors = fieldErrorsOf(actionData);
  const error = (id: string) => errorFor(errors, id);
  // What was typed in a refused form, so it is not lost.
  const typed = actionData && "values" in actionData ? actionData.values : null;
  const submitting = useNavigation().state === "submitting";
  const types = fees.filter((fee) => fee.kind === "attendance");
  const addons = fees.filter((fee) => fee.kind === "addon");
  // The form starts filled in for the signed-in person only while they have not registered themselves.
  const selfDone = mine.some((row) => row.email === me.email.toLowerCase());
  const due = mine.filter((row) => row.paymentStatus === "unpaid" && row.totalCents > 0);
  const dueCents = due.reduce((sum, row) => sum + row.totalCents, 0);

  const day = DATE_MEDIUM;
  const when = (date: Date) => formatDate(date, DATE_TIME) ?? "";
  const place = [edition.venueName, edition.city].filter(Boolean).join(", ");

  return (
    <div className="cap-column cap-stack" data-gap="6">
      <Stack gap={2}>
        <Title as="h1" size={2}>
          Register
        </Title>
        <p>
          <strong>{edition.name}</strong>
        </p>
        <Text size="small" tone="muted">
          {[
            edition.meetingStartsAt ? formatDate(edition.meetingStartsAt, day) : null,
            place || null,
            registrationDateLine(edition, when),
          ]
            .filter(Boolean)
            .join(" \u00b7 ")}
        </Text>
      </Stack>

      <FormErrors errors={errors} post={actionData} />
      <FormStatus status={status} />
      {paymentNotice ? (
        <Banner tone={PAYMENT_NOTICES[paymentNotice].tone}>
          {PAYMENT_NOTICES[paymentNotice].text}
        </Banner>
      ) : null}

      {window === "notYet" ? (
        <Banner tone="info">{registrationClosedLine(edition, "notYet", when)}</Banner>
      ) : null}
      {window === "closed" ? (
        <Banner tone="warn">{registrationClosedLine(edition, "closed", when)}</Banner>
      ) : null}

      {mine.length > 0 ? (
        <Panel title="Your registrations">
          <Stack gap={4}>
            <ul className="divided">
              {mine.map((row) => (
                <li key={row.id} className="cap-spread row-pad">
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
              ))}
            </ul>
            {due.length > 0 ? (
              <div className="cap-spread">
                <strong>Left to pay</strong>
                <strong className="tabular">{formatMoney(dueCents, due[0].currency)}</strong>
              </div>
            ) : null}
            {payWith && due.length > 0 ? (
              <Stack as={Form} method="post" gap={2}>
                <input type="hidden" name="intent" value="pay" />
                <div>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="cap-btn"
                    data-variant="primary"
                  >
                    Pay {formatMoney(dueCents, due[0].currency)} with {payWith}
                  </button>
                </div>
                <Text size="small" tone="muted">
                  You pay on {payWith} and come back here. Paying by check or invoice instead? An
                  organizer records it.
                </Text>
              </Stack>
            ) : null}
            {due.length > 0 ? (
              <Stack gap={2}>
                {edition.paymentInstructions ? (
                  <p className="pay-instructions">{edition.paymentInstructions}</p>
                ) : null}
                {!payWith ? (
                  <Text size="small" tone="muted">
                    {edition.paymentInstructions
                      ? "An organizer marks it paid here once your payment arrives."
                      : "Pay by check or at the meeting. An organizer marks it paid here once it arrives."}
                  </Text>
                ) : null}
              </Stack>
            ) : null}
          </Stack>
        </Panel>
      ) : null}

      {window === "open" && types.length > 0 ? (
        <Panel title={mine.length > 0 ? "Register another person" : "Your registration"}>
          <Stack as={Form} method="post" noValidate key={mine.length} gap={6}>
            <TypeChoice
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
                        ? `Early price until ${formatDate(fee.earlyUntil, day)}, then ${formatMoney(fee.amountCents, fee.currency)}.`
                        : null,
                      fee.description,
                    ]
                      .filter(Boolean)
                      .join(" ") || undefined,
                };
              })}
            />

            {addons.length > 0 ? (
              <FieldSet legend="Add-ons">
                <ul className="divided">
                  {addons.map((fee) => (
                    <li key={fee.id} className="addon-row row-pad">
                      <label htmlFor={`addon-${fee.id}`}>
                        <strong>{fee.label}</strong>{" "}
                        <span className="tabular">
                          {formatMoney(fee.priceCents, fee.currency)} each
                        </span>
                        {fee.description ? (
                          <Text as="span" size="small" tone="muted" className="block">
                            {fee.description}
                          </Text>
                        ) : null}
                      </label>
                      <input
                        id={`addon-${fee.id}`}
                        name={`addon:${fee.id}`}
                        aria-invalid={error(`addon-${fee.id}`) ? true : undefined}
                        aria-describedby={
                          error(`addon-${fee.id}`) ? `addon-${fee.id}-error` : undefined
                        }
                        type="number"
                        inputMode="numeric"
                        min={0}
                        max={20}
                        defaultValue={typed?.addons?.[fee.id] ?? 0}
                        className="cap-input quantity"
                      />
                      <p
                        className="cap-field-error"
                        id={`addon-${fee.id}-error`}
                        hidden={!error(`addon-${fee.id}`)}
                      >
                        {error(`addon-${fee.id}`)}
                      </p>
                    </li>
                  ))}
                </ul>
              </FieldSet>
            ) : null}

            <FieldSet legend="Who is attending">
              <Stack gap={4}>
                <div className="cap-grid" data-cols="2">
                  <TextField
                    id="firstName"
                    error={error("firstName")}
                    name="firstName"
                    label="First name"
                    type="text"
                    required
                    autoComplete="given-name"
                    defaultValue={typed ? typed.firstName : selfDone ? "" : me.firstName}
                  />
                  <TextField
                    id="lastName"
                    error={error("lastName")}
                    name="lastName"
                    label="Last name"
                    type="text"
                    required
                    autoComplete="family-name"
                    defaultValue={typed ? typed.lastName : selfDone ? "" : me.lastName}
                  />
                </div>
                <TextField
                  id="email"
                  error={error("email")}
                  name="email"
                  label="Email"
                  type="email"
                  required
                  help="The receipt and meeting news go here."
                  defaultValue={typed ? typed.email : selfDone ? "" : me.email}
                />
                <div className="cap-grid" data-cols="2">
                  <TextField
                    id="institution"
                    name="institution"
                    label="Institution"
                    type="text"
                    autoComplete="organization"
                    defaultValue={typed?.institution ?? ""}
                  />
                  <TextField
                    id="badgeName"
                    name="badgeName"
                    label="Name on badge, if different"
                    type="text"
                    defaultValue={typed?.badgeName ?? ""}
                  />
                </div>
              </Stack>
            </FieldSet>

            <FieldSet legend="Anything we should plan for">
              <Stack gap={4}>
                <TextField
                  id="dietary"
                  name="dietary"
                  label="Dietary needs"
                  help="Vegetarian or an allergy, for example."
                  type="text"
                  defaultValue={typed?.dietary ?? ""}
                />
                <TextField
                  id="accessNeeds"
                  name="accessNeeds"
                  label="Access needs"
                  type="text"
                  defaultValue={typed?.accessNeeds ?? ""}
                />
                <TextField
                  id="emergencyContact"
                  name="emergencyContact"
                  label="Emergency contact"
                  help="A name and a phone number."
                  type="text"
                  defaultValue={typed?.emergencyContact ?? ""}
                />
              </Stack>
            </FieldSet>

            <Stack gap={3}>
              <Check
                id="conductAgreed"
                name="conductAgreed"
                required
                aria-invalid={error("conductAgreed") ? true : undefined}
                aria-describedby={error("conductAgreed") ? "conductAgreed-error" : undefined}
                defaultChecked={typed?.conductAgreed ?? false}
                label="I will treat everyone at the meeting with respect, and I understand organizers may ask anyone who does not to leave. (Required)"
              />
              <p
                className="cap-field-error"
                id="conductAgreed-error"
                hidden={!error("conductAgreed")}
              >
                {error("conductAgreed")}
              </p>
              <Check
                name="photoOk"
                defaultChecked={typed?.photoOk ?? false}
                label="The branch may use photos of me taken at the meeting."
              />
            </Stack>

            <Stack gap={2}>
              <div>
                <button
                  type="submit"
                  disabled={submitting}
                  className="cap-btn"
                  data-variant="primary"
                >
                  {submitting ? "Registering..." : "Register"}
                </button>
              </div>
              <Text size="small" tone="muted">
                {payWith
                  ? "You see your total and pay on the next step."
                  : "You see your total on the next step."}
              </Text>
            </Stack>
          </Stack>
        </Panel>
      ) : null}

      {window === "open" && types.length === 0 ? (
        <Empty
          kind="nothing-yet"
          title="Registration types have not been set for this meeting yet."
        />
      ) : null}
    </div>
  );
}
