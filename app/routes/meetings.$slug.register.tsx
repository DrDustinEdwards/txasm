import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { notifyRegistration } from "~/lib/notify.server";
import { Text, Title } from "capsomer/react/text";
import { Stack } from "capsomer/react/stack";
import { Form, redirect, useActionData, useNavigation, useRouteLoaderData } from "react-router";
import { Banner } from "capsomer/react/banner";
import { Panel } from "capsomer/react/panel";
import { Check, FieldSet, TextField } from "capsomer/react/field";
import { checkInQr } from "~/lib/check-in-qr.server";
import { RegistrationTickets } from "~/components/check-in-ticket";
import { RegistrationRow } from "~/components/registration-row";
import "capsomer/plan-choice.css";
import { PlanChoice } from "capsomer/react/price-card";
import { errorProps, FieldError, FormErrors } from "~/components/form-errors";
import { errorFor, fieldErrorsOf } from "~/lib/field-errors";
import { Empty } from "capsomer/react/empty";
import type { Route } from "./+types/meetings.$slug.register";
import { pageTitle } from "~/lib/site-meta";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { formatMoney } from "@dustinedwards/site-runtime/money";
import { readForm } from "@dustinedwards/site-runtime/body";
import { requireActor } from "~/lib/auth.server";
import { overLimit, RATES, TOO_MANY } from "~/lib/rate-limits.server";
import {
  orNotFound,
  getDataAccess,
  refundsEndAt,
  registrationWindow,
  type PlatformSettings,
} from "~/lib/data-access";
import { DATE_RANGE, formatDeadline, joinMeta, splitName } from "~/lib/format";
import { ATTENDEE_LIMITS, MAX_ADDON_QUANTITY } from "~/lib/vocab";
import { AttendeeAnswerFields } from "~/components/attendee-answer-fields";
import { Link } from "capsomer/react/link";
import { formError, FORM_LIMIT } from "~/lib/form.server";
import { parseRegistration } from "~/lib/registration-form.server";
import { dateRange } from "capsomer/behavior/time";
import "~/styles/member.css";

import { PAYMENT_NOTICES } from "~/lib/payments/notices";
import { registrationClosedLine, registrationDateLine } from "~/lib/window-notices";
import { PAYMENT_OUTCOMES, paymentProvider, startCheckout } from "~/lib/payments/checkout.server";

export const handle = { hydrate: true };

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Register"));
}

export async function loader({ request, context, params }: Route.LoaderArgs) {
  const { user, actor } = await requireActor(request);
  const { env } = context.get(cloudflareContext);
  const da = getDataAccess(env);
  const edition = await orNotFound(da.editions.getForMember(actor, params.slug));
  const outcome = new URL(request.url).searchParams.get("payment");
  const [settings, openFees, mine, codes] = await Promise.all([
    da.settings.get(),
    da.registrationCategories.listOpen(edition.id),
    da.registrations.listMine(actor, edition.id),
    da.checkIn.mine(actor, edition.id),
  ]);
  // A fee with no places left stays listed, marked full, so nobody picks it and meets the error.
  const fees = await Promise.all(
    openFees.map(async (fee) => ({
      ...fee,
      full: fee.capacity !== null && (await da.registrations.taken(fee)) >= fee.capacity,
    })),
  );
  const { firstName, lastName } = splitName(user.name);
  return {
    edition: {
      name: edition.name,
      status: edition.status,
      paymentInstructions: edition.paymentInstructions,
      meetingStartsAt: edition.meetingStartsAt,
      meetingEndsAt: edition.meetingEndsAt,
      venueName: edition.venueName,
      city: edition.city,
      registrationOpensAt: edition.registrationOpensAt,
      registrationClosesAt: edition.registrationClosesAt,
    },
    window: registrationWindow(edition),
    fees,
    noRefundAfter: refundsEndAt(settings, openFees),
    // The code of conduct agreement, as Settings words it; none asked while it is empty.
    conduct: settings.conductText ? { text: settings.conductText, url: settings.conductUrl } : null,
    mine: mine.filter((row) => row.status === "active"),
    tickets: codes.map((row) => ({
      id: row.id,
      name: `${row.firstName} ${row.lastName}`,
      ticket: checkInQr(env.BETTER_AUTH_URL, row.editionId, row.checkInCode),
    })),
    me: { firstName, lastName, email: user.email },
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
      const registrationId = String(form.get("registrationId") ?? "");
      await da.registrations.cancelMine(actor, registrationId);
      await notifyRegistration(env, registrationId, "canceled");
      return { ok: "Registration canceled." };
    }
    const input = parseRegistration(form);
    try {
      const made = await da.registrations.register(actor, edition.id, input);
      await notifyRegistration(env, made.id, "registered");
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
  const {
    edition,
    window,
    fees,
    noRefundAfter,
    conduct,
    mine,
    tickets,
    me,
    payWith,
    paymentNotice,
  } = loaderData;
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

  const contactEmail = useRouteLoaderData<{ settings?: PlatformSettings }>("root")?.settings
    ?.contactEmail;
  const when = (date: Date) => formatDeadline(date) ?? "";
  const place = [edition.venueName, edition.city].filter(Boolean).join(", ");

  return (
    <div className="member-page">
      <div className="member-head">
        <Title as="h1" size={2}>
          Register for the {edition.name}
        </Title>
        <p className="member-facts">
          {joinMeta([
            dateRange(edition.meetingStartsAt, edition.meetingEndsAt, DATE_RANGE),
            place,
            // A closed window says so in its banner, so the line does not repeat it.
            window === "closed" ? null : registrationDateLine(edition, when),
          ])}
        </p>
      </div>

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
        <Panel title="Your Registrations">
          <Stack gap={4}>
            <ul className="divided">
              {mine.map((row) => (
                <RegistrationRow key={row.id} row={row} />
              ))}
            </ul>
            <p>
              <Link to="/my/registrations">
                Change answers or get a receipt on My Registrations
              </Link>
            </p>
            {due.length > 0 ? (
              <div className="cap-spread">
                <strong>Left to pay</strong>
                <strong className="tabular">{formatMoney(dueCents, due[0].currency)}</strong>
              </div>
            ) : null}
            {due.some((row) => row.noRefundAfter) ? (
              <p>
                Registration fees are not refunded after{" "}
                {formatDeadline(
                  new Date(Math.max(...due.map((row) => row.noRefundAfter?.getTime() ?? 0))),
                )}
                .
              </p>
            ) : null}
            {payWith && due.length > 0 ? (
              <Form method="post">
                <input type="hidden" name="intent" value="pay" />
                <button
                  type="submit"
                  disabled={submitting}
                  className="cap-btn"
                  data-variant="primary"
                >
                  Pay {formatMoney(dueCents, due[0].currency)} with {payWith}
                </button>
              </Form>
            ) : null}
            {due.length > 0 ? (
              <Stack gap={2}>
                {edition.paymentInstructions ? (
                  <p className="pay-instructions">{edition.paymentInstructions}</p>
                ) : null}
                {!payWith && !edition.paymentInstructions ? (
                  <p>
                    Your registration is held until payment is recorded.
                    {contactEmail ? (
                      <>
                        {" "}
                        To arrange payment, write to{" "}
                        <a href={`mailto:${contactEmail}`}>{contactEmail}</a>.
                      </>
                    ) : null}
                  </p>
                ) : null}
              </Stack>
            ) : null}
          </Stack>
        </Panel>
      ) : null}

      {tickets.length > 0 ? (
        <Panel title="Check-In Codes">
          <RegistrationTickets rows={tickets} />
        </Panel>
      ) : null}

      {window === "open" && types.length > 0 ? (
        <Panel title={mine.length > 0 ? "Register Another Person" : "Your Registration"}>
          <Stack as={Form} method="post" noValidate key={mine.length} gap={6}>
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
                        {...errorProps(`addon-${fee.id}`, error(`addon-${fee.id}`))}
                        type="number"
                        inputMode="numeric"
                        min={0}
                        max={MAX_ADDON_QUANTITY}
                        defaultValue={typed?.addons?.[fee.id] ?? 0}
                        className="cap-input quantity"
                      />
                      <FieldError id={`addon-${fee.id}`} error={error(`addon-${fee.id}`)} />
                    </li>
                  ))}
                </ul>
              </FieldSet>
            ) : null}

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
                    autoComplete="given-name"
                    maxLength={ATTENDEE_LIMITS.firstName}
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
                    maxLength={ATTENDEE_LIMITS.lastName}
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
                  maxLength={ATTENDEE_LIMITS.email}
                  defaultValue={typed ? typed.email : selfDone ? "" : me.email}
                />
                <AttendeeAnswerFields values={typed} />
              </Stack>
            </FieldSet>

            <Stack gap={3}>
              {conduct ? (
                <>
                  <Check
                    id="conductAgreed"
                    name="conductAgreed"
                    required
                    {...errorProps("conductAgreed", error("conductAgreed"))}
                    defaultChecked={typed?.conductAgreed ?? false}
                    label={`${conduct.text} (Required)`}
                  />
                  {conduct.url ? (
                    <p>
                      <Link to={conduct.url} reloadDocument>
                        Code of Conduct
                      </Link>
                    </p>
                  ) : null}
                  <FieldError id="conductAgreed" error={error("conductAgreed")} />
                </>
              ) : null}
              {noRefundAfter ? (
                <>
                  <Check
                    id="refundPolicyAgreed"
                    name="refundPolicyAgreed"
                    required
                    {...errorProps("refundPolicyAgreed", error("refundPolicyAgreed"))}
                    defaultChecked={typed?.refundPolicyAgreed ?? false}
                    label={`I understand registration fees are not refunded after ${formatDeadline(noRefundAfter)}. (Required)`}
                  />
                  <FieldError id="refundPolicyAgreed" error={error("refundPolicyAgreed")} />
                </>
              ) : null}
            </Stack>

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
