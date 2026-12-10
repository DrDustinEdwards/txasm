import { Field } from "capsomer/react/field";
import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { Stack } from "capsomer/react/stack";
import { data, useActionData } from "react-router";
import { Panel } from "capsomer/react/panel";
import { ButtonLink } from "capsomer/react/link";
import { Empty } from "capsomer/react/empty";
import { Pill } from "capsomer/react/status";
import { Text, Title } from "capsomer/react/text";
import { AdminPage } from "~/components/admin-page";
import { FeeFields } from "~/components/fee-fields";
import type { Route } from "./+types/admin.editions.$editionId.categories";
import { pageTitle } from "~/lib/site-meta";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { requireArea } from "~/lib/auth.server";
import { getDataAccess, isAdmin } from "~/lib/data-access";
import { REGISTRATION_KINDS } from "~/lib/vocab";
import { IntentForm, useResetKey } from "~/components/intent-form";
import { formatDeadline } from "~/lib/format";
import { formatMoney } from "@dustinedwards/site-runtime/money";
import { readForm } from "@dustinedwards/site-runtime/body";
import { formError, FORM_LIMIT } from "~/lib/form.server";
import { parseFee } from "~/lib/registration-form.server";
import { NativeSelect } from "capsomer/react/select-native";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Fees"));
}

export async function loader({ request, context, params }: Route.LoaderArgs) {
  const { actor } = await requireArea(request, "registrations");
  const da = getDataAccess(context.get(cloudflareContext).env);
  const [edition, fees, editions] = await Promise.all([
    da.editions.getById(actor, params.editionId),
    da.registrationCategories.listForEdition(actor, params.editionId),
    da.editions.list(actor),
  ]);
  return {
    edition: { id: edition.id, name: edition.name },
    allowReal: isAdmin(actor) && edition.isTest,
    fees,
    others: editions
      .filter((e) => e.id !== params.editionId)
      .map((e) => ({ id: e.id, name: e.name })),
  };
}

export async function action({ request, context, params }: Route.ActionArgs) {
  const { actor } = await requireArea(request, "registrations");
  const form = await readForm(request, FORM_LIMIT);
  const da = getDataAccess(context.get(cloudflareContext).env);
  try {
    switch (form.get("intent")) {
      case "copy":
        await da.registrationCategories.copyFrom(
          actor,
          params.editionId,
          String(form.get("fromEditionId") ?? ""),
        );
        return { ok: "Fees copied." };
      case "create":
        await da.registrationCategories.create(actor, params.editionId, parseFee(form));
        return { ok: "Fee added.", added: true };
      default:
        return data({ error: "Unknown action." }, { status: 400 });
    }
  } catch (error) {
    return formError(error);
  }
}

export default function EditionFees({ loaderData }: Route.ComponentProps) {
  const { edition, fees, others, allowReal } = loaderData;
  const actionData = useActionData<typeof action>();
  const status = useActionStatus(actionData);
  const addKey = useResetKey(actionData, !!actionData && "added" in actionData);

  return (
    <AdminPage title="Fees" edition={edition}>
      <FormStatus status={status} />

      {fees.length === 0 ? (
        <Empty kind="nothing-yet" title="No fees yet." />
      ) : (
        REGISTRATION_KINDS.map((kind) => {
          const list = fees.filter((fee) => fee.kind === kind);
          if (list.length === 0) return null;
          return (
            <Stack as="section" gap={2} key={kind}>
              <Title size={5}>{kind === "attendance" ? "Registration Types" : "Add-Ons"}</Title>
              <ul className="divided">
                {list.map((fee) => (
                  <li key={fee.id} className="addon-row row-pad">
                    <Stack gap={1}>
                      <span>
                        <strong>{fee.label}</strong>{" "}
                        {fee.active ? null : <Pill tone="muted">Not offered</Pill>}
                      </span>
                      {fee.description ? (
                        <Text as="span" size="small" tone="muted">
                          {fee.description}
                        </Text>
                      ) : null}
                      {fee.earlyAmountCents !== null && fee.earlyUntil ? (
                        <Text as="span" size="small" tone="muted">
                          {formatMoney(fee.earlyAmountCents, fee.currency)} until{" "}
                          {formatDeadline(fee.earlyUntil)}
                        </Text>
                      ) : null}
                      {fee.realPayment ? <Pill tone="warn">Real Payment</Pill> : null}
                      {fee.capacity === null ? null : (
                        <Text as="span" size="small" tone="muted">
                          Limit of {fee.capacity}
                        </Text>
                      )}
                    </Stack>
                    <span className="cap-cluster" data-justify="end">
                      <strong className="tabular">
                        {formatMoney(fee.amountCents, fee.currency)}
                      </strong>
                      <ButtonLink
                        to={`/admin/editions/${edition.id}/categories/${fee.id}`}
                        size="sm"
                      >
                        Edit<span className="cap-sr-only"> {fee.label}</span>
                      </ButtonLink>
                    </span>
                  </li>
                ))}
              </ul>
            </Stack>
          );
        })
      )}

      <Panel title="Add a Fee">
        <IntentForm key={addKey} intent="create" submit="Add fee" busy="Adding...">
          <FeeFields allowReal={allowReal} />
        </IntentForm>
      </Panel>

      {fees.length === 0 && others.length > 0 ? (
        <Panel title="Copy Another Meeting's Fees">
          <IntentForm intent="copy" submit="Copy fees" size="sm">
            <Field label="Meeting" id="fromEditionId">
              <NativeSelect
                id="fromEditionId"
                name="fromEditionId"
                options={others.map((e) => ({ value: e.id, label: e.name }))}
              />
            </Field>
          </IntentForm>
        </Panel>
      ) : null}
    </AdminPage>
  );
}
