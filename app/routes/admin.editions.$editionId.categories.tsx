import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { Stack } from "capsomer/react/stack";
import { Form, redirect, useActionData, useNavigation } from "react-router";
import { Panel } from "capsomer/react/panel";
import { ButtonLink } from "capsomer/react/link";
import { Empty } from "capsomer/react/empty";
import { Pill } from "capsomer/react/status";
import { Text, Title } from "capsomer/react/text";
import { EditionPageHead } from "~/components/edition-page-head";
import { FeeFields } from "~/components/fee-fields";
import type { Route } from "./+types/admin.editions.$editionId.categories";
import { pageTitle } from "~/lib/site-meta";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { requireAdmin } from "~/lib/auth.server";
import { getDataAccess } from "~/lib/data-access";
import { REGISTRATION_KINDS } from "~/lib/vocab";
import { DATE_TIME } from "~/lib/format";
import { formatDate } from "capsomer/behavior/time";
import { formatMoney } from "@dustinedwards/site-runtime/money";
import { readForm } from "@dustinedwards/site-runtime/body";
import { formError, FORM_LIMIT } from "~/lib/form.server";
import { parseFee } from "~/lib/registration-form.server";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Registration fees"));
}

export async function loader({ request, context, params }: Route.LoaderArgs) {
  const { actor } = await requireAdmin(request);
  const da = getDataAccess(context.get(cloudflareContext).env);
  const [edition, fees, editions] = await Promise.all([
    da.editions.getById(actor, params.editionId),
    da.registrationCategories.listForEdition(actor, params.editionId),
    da.editions.list(actor),
  ]);
  return {
    edition: { id: edition.id, name: edition.name },
    fees,
    others: editions
      .filter((e) => e.id !== params.editionId)
      .map((e) => ({ id: e.id, name: e.name })),
  };
}

export async function action({ request, context, params }: Route.ActionArgs) {
  const { actor } = await requireAdmin(request);
  const form = await readForm(request, FORM_LIMIT);
  const da = getDataAccess(context.get(cloudflareContext).env);
  try {
    if (form.get("intent") === "copy") {
      await da.registrationCategories.copyFrom(
        actor,
        params.editionId,
        String(form.get("fromEditionId") ?? ""),
      );
    } else {
      await da.registrationCategories.create(actor, params.editionId, parseFee(form));
    }
  } catch (error) {
    return formError(error);
  }
  return redirect(`/admin/editions/${params.editionId}/categories`);
}

export default function EditionFees({ loaderData }: Route.ComponentProps) {
  const { edition, fees, others } = loaderData;
  const status = useActionStatus(useActionData<typeof action>());
  const submitting = useNavigation().state === "submitting";

  return (
    <Stack gap={7}>
      <EditionPageHead
        title="Registration fees"
        edition={edition}
        links={[{ to: `/admin/editions/${edition.id}/registrations`, label: "Registrations" }]}
      />

      <FormStatus status={status} />

      {fees.length === 0 ? (
        <Empty
          kind="nothing-yet"
          title="No fees yet. Add each registration type and add-on below, or copy another meeting's."
        />
      ) : (
        REGISTRATION_KINDS.map((kind) => {
          const list = fees.filter((fee) => fee.kind === kind);
          if (list.length === 0) return null;
          return (
            <Stack as="section" gap={2} key={kind}>
              <Title size={5}>{kind === "attendance" ? "Registration types" : "Add-ons"}</Title>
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
                          {formatDate(fee.earlyUntil, DATE_TIME)}
                        </Text>
                      ) : null}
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

      <Panel title="Add a fee">
        <Stack as={Form} method="post" noValidate>
          <FeeFields />
          <button type="submit" disabled={submitting} className="cap-btn" data-variant="primary">
            {submitting ? "Adding..." : "Add fee"}
          </button>
        </Stack>
      </Panel>

      {fees.length === 0 && others.length > 0 ? (
        <Panel title="Copy another meeting's fees">
          <Stack as={Form} method="post">
            <input type="hidden" name="intent" value="copy" />
            <Stack gap={2}>
              <label htmlFor="fromEditionId" className="cap-field-label">
                Meeting
              </label>
              <select id="fromEditionId" name="fromEditionId" className="cap-select">
                {others.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.name}
                  </option>
                ))}
              </select>
            </Stack>
            <button type="submit" disabled={submitting} className="cap-btn">
              Copy fees
            </button>
          </Stack>
        </Panel>
      ) : null}
    </Stack>
  );
}
