import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { Stack } from "capsomer/react/stack";
import { TextField } from "capsomer/react/field";
import { Form, redirect, useActionData, useNavigation } from "react-router";
import { Panel } from "capsomer/react/panel";
import { Text } from "capsomer/react/text";
import { Empty } from "capsomer/react/empty";
import { ButtonLink } from "capsomer/react/link";
import { Pill } from "capsomer/react/status";
import "capsomer/disclosure.css";
import { Disclosure } from "capsomer/react/disclosure";
import { EditionPageHead } from "~/components/edition-page-head";
import { SortOrderField } from "~/components/sort-order-field";
import type { Route } from "./+types/admin.editions.$editionId.sponsors";
import { pageTitle } from "~/lib/site-meta";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { requireChair, requireChairEdition } from "~/lib/auth.server";
import { getDataAccess } from "~/lib/data-access";
import { SPONSOR_TIERS } from "~/lib/vocab";
import { readForm } from "@dustinedwards/site-runtime/body";
import { formError, parseSortOrder, FORM_LIMIT } from "~/lib/form.server";
import { confirmSubmit } from "capsomer/behavior/confirm-dialog";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Sponsors"));
}

export async function loader({ request, params }: Route.LoaderArgs) {
  const { actor, da, edition } = await requireChairEdition(request, params.editionId);
  const sponsors = await da.sponsors.listForEdition(actor, params.editionId);
  return { edition, sponsors };
}

function readInput(form: FormData) {
  return {
    name: String(form.get("name") ?? ""),
    tier: String(form.get("tier") ?? ""),
    url: String(form.get("url") ?? ""),
    sortOrder: parseSortOrder(form.get("sortOrder")),
  };
}

export async function action({ request, context, params }: Route.ActionArgs) {
  const { actor } = await requireChair(request, params.editionId);
  const da = getDataAccess(context.get(cloudflareContext).env);
  const form = await readForm(request, FORM_LIMIT);
  const intent = String(form.get("intent") ?? "");
  const back = `/admin/editions/${params.editionId}/sponsors`;

  try {
    if (intent === "remove") {
      const id = String(form.get("sponsorId") ?? "");
      if (id) await da.sponsors.remove(actor, id);
      return redirect(back);
    }

    if (intent === "create") {
      await da.sponsors.create(actor, { editionId: params.editionId, ...readInput(form) });
      return redirect(back);
    }

    if (intent === "update") {
      await da.sponsors.update(actor, String(form.get("sponsorId") ?? ""), readInput(form));
      return redirect(back);
    }
  } catch (error) {
    return formError(error);
  }

  return { error: "Unknown action." };
}

type Sponsor = Route.ComponentProps["loaderData"]["sponsors"][number];

function SponsorFields({ sponsor }: { sponsor?: Sponsor }) {
  const idBase = sponsor ? sponsor.id : "new";
  return (
    <div className="cap-grid" data-cols="2">
      <div className="span-2">
        <TextField
          id={`name-${idBase}`}
          label="Name"
          name="name"
          type="text"
          required
          defaultValue={sponsor?.name ?? ""}
          placeholder="Acme Biosciences"
        />
      </div>
      <Stack gap={2}>
        <label htmlFor={`tier-${idBase}`} className="cap-field-label">
          Tier
        </label>
        <input
          id={`tier-${idBase}`}
          name="tier"
          type="text"
          list={`tiers-${idBase}`}
          defaultValue={sponsor?.tier ?? ""}
          placeholder="Gold"
          className="cap-input"
        />
        <datalist id={`tiers-${idBase}`}>
          {SPONSOR_TIERS.map((tier) => (
            <option key={tier} value={tier} />
          ))}
        </datalist>
      </Stack>
      <SortOrderField id={`sort-${idBase}`} defaultValue={sponsor?.sortOrder} />
      <div className="span-2">
        <TextField
          id={`url-${idBase}`}
          label="Website"
          name="url"
          type="url"
          defaultValue={sponsor?.url ?? ""}
          placeholder="https://example.com"
        />
      </div>
    </div>
  );
}

export default function Sponsors({ loaderData }: Route.ComponentProps) {
  const { edition, sponsors } = loaderData;
  const actionData = useActionData<typeof action>();
  const navigation = useNavigation();
  const submitting = navigation.state === "submitting";
  const status = useActionStatus(actionData);

  return (
    <Stack gap={6}>
      <EditionPageHead title="Sponsors" edition={edition} />
      <Text tone="muted">
        Who supports this meeting, shown on the public sponsors page by tier.
      </Text>

      <FormStatus status={status} />

      {sponsors.length === 0 ? (
        <Empty
          kind="nothing-yet"
          title="No sponsors yet."
          action={<ButtonLink to="#add-sponsor">Add a sponsor</ButtonLink>}
        />
      ) : (
        <ul className="divided" aria-label="Sponsors">
          {sponsors.map((sponsor) => (
            <li key={sponsor.id} className="row-pad">
              <Stack gap={2}>
                <div className="cap-spread">
                  <Stack gap={1}>
                    <span className="cap-cluster">
                      <strong>{sponsor.name}</strong>
                      {sponsor.tier ? <Pill tone="info">{sponsor.tier}</Pill> : null}
                    </span>
                    {sponsor.url ? (
                      <Text as="span" size="small" tone="muted">
                        {sponsor.url}
                      </Text>
                    ) : null}
                  </Stack>
                  <Form method="post">
                    <input type="hidden" name="intent" value="remove" />
                    <input type="hidden" name="sponsorId" value={sponsor.id} />
                    <button
                      type="submit"
                      onClick={(e) =>
                        confirmSubmit(e, {
                          title: `Remove ${sponsor.name}?`,
                          action: "Remove sponsor",
                        })
                      }
                      className="cap-btn"
                      data-variant="danger"
                      data-size="sm"
                    >
                      Remove<span className="cap-sr-only"> {sponsor.name}</span>
                    </button>
                  </Form>
                </div>

                <Disclosure summary="Edit sponsor" size="sm" marker="triangle">
                  <Stack as={Form} method="post" noValidate gap={4}>
                    <input type="hidden" name="intent" value="update" />
                    <input type="hidden" name="sponsorId" value={sponsor.id} />
                    <SponsorFields sponsor={sponsor} />
                    <div className="cap-cluster">
                      <button
                        type="submit"
                        disabled={submitting}
                        className="cap-btn"
                        data-size="sm"
                      >
                        Save sponsor
                      </button>
                    </div>
                  </Stack>
                </Disclosure>
              </Stack>
            </li>
          ))}
        </ul>
      )}

      <Panel title="Add a sponsor" id="add-sponsor">
        <Stack as={Form} method="post" noValidate>
          <input type="hidden" name="intent" value="create" />
          <SponsorFields />
          <div className="cap-cluster">
            <button type="submit" disabled={submitting} className="cap-btn" data-variant="primary">
              {submitting ? "Adding..." : "Add sponsor"}
            </button>
          </div>
        </Stack>
      </Panel>
    </Stack>
  );
}
