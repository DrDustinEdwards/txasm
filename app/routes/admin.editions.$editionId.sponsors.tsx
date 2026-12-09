import { IntentForm } from "~/components/intent-form";
import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { Stack } from "capsomer/react/stack";
import { TextField } from "capsomer/react/field";
import { useActionData } from "react-router";
import { Panel } from "capsomer/react/panel";
import { Text } from "capsomer/react/text";
import { Empty } from "capsomer/react/empty";
import { Pill } from "capsomer/react/status";
import "capsomer/disclosure.css";
import { EditDisclosure } from "~/components/hidden-subject";
import { AdminPage } from "~/components/admin-page";
import { SortOrderField } from "~/components/sort-order-field";
import type { Route } from "./+types/admin.editions.$editionId.sponsors";
import { pageTitle } from "~/lib/site-meta";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { requireChairEdition, requireChairForm } from "~/lib/auth.server";
import { SPONSOR_TIERS } from "~/lib/vocab";
import { runAdminIntent, parseSortOrder } from "~/lib/form.server";
import { ConfirmForm } from "~/components/confirm-form";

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

export async function action({ request, params }: Route.ActionArgs) {
  const { actor, da, form, intent } = await requireChairForm(request, params.editionId);
  const back = `/admin/editions/${params.editionId}/sponsors`;

  const id = String(form.get("sponsorId") ?? "");
  return runAdminIntent(intent, back, {
    remove: async () => (id ? da.sponsors.remove(actor, id) : undefined),
    create: () => da.sponsors.create(actor, { editionId: params.editionId, ...readInput(form) }),
    update: () => da.sponsors.update(actor, id, readInput(form)),
  });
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
  const status = useActionStatus(actionData);

  return (
    <AdminPage title="Sponsors" edition={edition}>
      <FormStatus status={status} />

      {sponsors.length === 0 ? (
        <Empty kind="nothing-yet" title="No sponsors yet." />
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
                  <ConfirmForm
                    intent="remove"
                    fields={{ sponsorId: sponsor.id }}
                    confirm={{ title: `Remove ${sponsor.name}?`, action: "Remove sponsor" }}
                  >
                    Remove<span className="cap-sr-only"> {sponsor.name}</span>
                  </ConfirmForm>
                </div>

                <EditDisclosure label="Edit sponsor" subject={sponsor.name}>
                  <IntentForm
                    intent="update"
                    fields={{ sponsorId: sponsor.id }}
                    submit="Save sponsor"
                    size="sm"
                    gap={4}
                  >
                    {" "}
                    <SponsorFields sponsor={sponsor} />
                  </IntentForm>
                </EditDisclosure>
              </Stack>
            </li>
          ))}
        </ul>
      )}

      <Panel title="Add a Sponsor" id="add-sponsor">
        <IntentForm intent="create" submit="Add sponsor" busy="Adding...">
          {" "}
          <SponsorFields />
        </IntentForm>
      </Panel>
    </AdminPage>
  );
}
