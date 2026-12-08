import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { Text, Title } from "capsomer/react/text";
import { Stack } from "capsomer/react/stack";
import { Form, redirect, useActionData, useNavigation } from "react-router";
import { Banner } from "capsomer/react/banner";
import { Panel } from "capsomer/react/panel";
import { TextField } from "capsomer/react/field";
import type { Route } from "./+types/meetings.$slug.register";
import { pageTitle } from "~/lib/site-meta";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { formatMoney } from "@dustinedwards/site-runtime/money";
import { readForm } from "@dustinedwards/site-runtime/body";
import { requireActor } from "~/lib/auth.server";
import { orNotFound, getDataAccess, registrationWindow } from "~/lib/data-access";
import { DATE_TIME } from "~/lib/format";
import { formError, FORM_LIMIT } from "~/lib/form.server";
import { parseRegistration } from "~/lib/registration-form.server";
import { formatDate } from "capsomer/behavior/time";
import { PAYMENT_STATUS_LABELS } from "~/lib/vocab";
import {
  PAYMENT_OUTCOMES,
  type PaymentOutcome,
  paymentProvider,
  startCheckout,
} from "~/lib/payments/checkout.server";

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
  cancelled: { tone: "info", text: "Payment cancelled. Nothing was charged." },
};

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Register"));
}

export async function loader({ request, context, params }: Route.LoaderArgs) {
  const { user, actor } = await requireActor(request);
  const { env } = context.get(cloudflareContext);
  const da = getDataAccess(env);
  const edition = await orNotFound(da.editions.get(params.slug));
  const outcome = new URL(request.url).searchParams.get("payment");
  const [fees, mine] = await Promise.all([
    da.registrationCategories.listOpen(edition.id),
    da.registrations.listMine(actor, edition.id),
  ]);
  const [firstName = "", ...rest] = (user.name ?? "").split(" ");
  return {
    edition: {
      name: edition.name,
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
  const edition = await orNotFound(da.editions.get(params.slug));
  const form = await readForm(request, FORM_LIMIT);
  try {
    if (form.get("intent") === "pay") {
      const { env } = context.get(cloudflareContext);
      const provider = paymentProvider(env);
      if (!provider) return { error: "Online payment is not available. An organizer records it." };
      const started = await startCheckout(da, provider, actor, edition, env.BETTER_AUTH_URL);
      return "url" in started ? redirect(started.url) : started;
    }
    if (form.get("intent") === "cancel") {
      await da.registrations.cancelMine(actor, String(form.get("registrationId") ?? ""));
      return { ok: "Registration cancelled." };
    }
    const input = parseRegistration(form);
    await da.registrations.register(actor, edition.id, input);
    return { ok: `${input.firstName} ${input.lastName} is registered.` };
  } catch (error) {
    return formError(error);
  }
}

export default function Register({ loaderData }: Route.ComponentProps) {
  const { edition, window, fees, mine, me, payWith, paymentNotice } = loaderData;
  const status = useActionStatus(useActionData<typeof action>());
  const submitting = useNavigation().state === "submitting";
  const types = fees.filter((fee) => fee.kind === "attendance");
  const addons = fees.filter((fee) => fee.kind === "addon");
  // The form starts filled in for the signed-in person only while they have not registered themselves.
  const selfDone = mine.some((row) => row.email === me.email.toLowerCase());
  const due = mine.filter((row) => row.paymentStatus === "unpaid" && row.totalCents > 0);
  const dueCents = due.reduce((sum, row) => sum + row.totalCents, 0);

  return (
    <div className="cap-column cap-stack" data-gap="6">
      <Stack gap={3}>
        <Title as="h1" size={2}>
          Register
        </Title>
        <p>{edition.name}</p>
        {edition.registrationClosesAt ? (
          <Text size="small" tone="muted">
            Registration closes {formatDate(edition.registrationClosesAt, DATE_TIME)}.
          </Text>
        ) : null}
      </Stack>

      <FormStatus status={status} />
      {paymentNotice ? (
        <Banner tone={PAYMENT_NOTICES[paymentNotice].tone}>
          {PAYMENT_NOTICES[paymentNotice].text}
        </Banner>
      ) : null}

      {window === "notYet" ? (
        <Banner tone="info">
          {edition.registrationOpensAt
            ? `Registration opens ${formatDate(edition.registrationOpensAt, DATE_TIME)}.`
            : "Registration is not open yet."}
        </Banner>
      ) : null}
      {window === "closed" ? <Banner tone="warn">Registration has closed.</Banner> : null}

      {mine.length > 0 ? (
        <Stack as="section" gap={4}>
          <Title size={5}>Registered by you</Title>
          <ul className="divided">
            {mine.map((row) => (
              <li key={row.id} className="cap-spread row-pad">
                <span>
                  {row.firstName} {row.lastName}, {row.categoryLabel},{" "}
                  {formatMoney(row.totalCents, row.currency)}{" "}
                  <Text as="span" size="small" tone="muted">
                    ({PAYMENT_STATUS_LABELS[row.paymentStatus]})
                  </Text>
                </span>
                {row.paymentStatus === "paid" ? null : (
                  <Form method="post">
                    <input type="hidden" name="intent" value="cancel" />
                    <input type="hidden" name="registrationId" value={row.id} />
                    <button type="submit" className="cap-btn" data-variant="link" data-size="sm">
                      Cancel
                    </button>
                  </Form>
                )}
              </li>
            ))}
          </ul>
          {payWith && due.length > 0 ? (
            <Stack as={Form} method="post" gap={2}>
              <input type="hidden" name="intent" value="pay" />
              <p>
                To pay: <strong>{formatMoney(dueCents, due[0].currency)}</strong>
              </p>
              <button
                type="submit"
                disabled={submitting}
                className="cap-btn"
                data-variant="primary"
              >
                Pay now with {payWith}
              </button>
              <Text size="small" tone="muted">
                You pay on {payWith} and come back here. Paying by check or invoice instead? An
                organizer records it.
              </Text>
            </Stack>
          ) : null}
          {payWith ? null : (
            <Text size="small" tone="muted">
              Online payment is coming. Until then an organizer records your payment.
            </Text>
          )}
        </Stack>
      ) : null}

      {window === "open" && types.length > 0 ? (
        <Panel title={mine.length > 0 ? "Register another person" : "Your registration"}>
          <Stack as={Form} method="post" noValidate key={mine.length}>
            <fieldset className="cap-stack" data-gap="2">
              <legend className="cap-field-label">Registration type</legend>
              {types.map((fee) => (
                <label key={fee.id} className="cap-cluster">
                  <input type="radio" name="categoryId" value={fee.id} required />
                  <span>
                    {fee.label}, {formatMoney(fee.priceCents, fee.currency)}
                    {fee.priceCents !== fee.amountCents && fee.earlyUntil
                      ? ` (early price until ${formatDate(fee.earlyUntil, DATE_TIME)}, then ${formatMoney(fee.amountCents, fee.currency)})`
                      : ""}
                    {fee.description ? `. ${fee.description}` : ""}
                  </span>
                </label>
              ))}
            </fieldset>

            {addons.length > 0 ? (
              <fieldset className="cap-stack" data-gap="2">
                <legend className="cap-field-label">Add-ons</legend>
                {addons.map((fee) => (
                  <TextField
                    key={fee.id}
                    id={`addon-${fee.id}`}
                    name={`addon:${fee.id}`}
                    type="number"
                    min={0}
                    max={20}
                    defaultValue={0}
                    label={`${fee.label}, ${formatMoney(fee.priceCents, fee.currency)} each${fee.description ? `. ${fee.description}` : ""}`}
                  />
                ))}
              </fieldset>
            ) : null}

            <TextField
              id="firstName"
              name="firstName"
              label="First name"
              type="text"
              required
              autoComplete="given-name"
              defaultValue={selfDone ? "" : me.firstName}
            />
            <TextField
              id="lastName"
              name="lastName"
              label="Last name"
              type="text"
              required
              autoComplete="family-name"
              defaultValue={selfDone ? "" : me.lastName}
            />
            <TextField
              id="email"
              name="email"
              label="Email"
              type="email"
              required
              defaultValue={selfDone ? "" : me.email}
            />
            <TextField id="institution" name="institution" label="Institution" type="text" />
            <TextField
              id="badgeName"
              name="badgeName"
              label="Name on badge, if different"
              type="text"
            />
            <TextField id="dietary" name="dietary" label="Dietary needs (optional)" type="text" />
            <TextField
              id="accessNeeds"
              name="accessNeeds"
              label="Access needs (optional)"
              type="text"
            />
            <TextField
              id="emergencyContact"
              name="emergencyContact"
              label="Emergency contact name and phone (optional)"
              type="text"
            />
            <label className="cap-cluster">
              <input type="checkbox" name="photoOk" defaultChecked />
              <span>Photos of me at the meeting may be used by the branch.</span>
            </label>
            <label className="cap-cluster">
              <input type="checkbox" name="conductAgreed" required />
              <span>
                I will treat everyone at the meeting with respect, and I understand organizers may
                ask anyone who does not to leave.
              </span>
            </label>
            <button type="submit" disabled={submitting} className="cap-btn" data-variant="primary">
              {submitting ? "Registering..." : "Register"}
            </button>
          </Stack>
        </Panel>
      ) : null}

      {window === "open" && types.length === 0 ? (
        <Banner tone="info">Registration types have not been set for this meeting yet.</Banner>
      ) : null}
    </div>
  );
}
