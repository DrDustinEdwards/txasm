import { IntentForm } from "~/components/intent-form";
import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { TextField } from "capsomer/react/field";
import { useActionData } from "react-router";
import { Panel } from "capsomer/react/panel";
import { Stack } from "capsomer/react/stack";
import { ButtonLink } from "capsomer/react/link";
import { Empty } from "capsomer/react/empty";
import { Pill } from "capsomer/react/status";
import { AdminList, type ListColumn } from "~/components/list-view";
import { EditToggle, useOpenRows } from "~/components/row-edit";
import { queryList, type ListSpec } from "~/lib/list-query";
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

type SponsorRow = {
  id: string;
  name: string;
  tier: string | null;
  url: string | null;
  sortOrder: number;
};

/** The table's address: ?q=&tier=&sort=&dir=&page=. The tiers are the ones this meeting's sponsors have. */
function specFor(tiers: readonly string[]): ListSpec<SponsorRow> {
  return {
    search: (row) => `${row.name} ${row.tier ?? ""} ${row.url ?? ""}`,
    filters: [
      {
        key: "tier",
        label: "Tier",
        options: [
          { value: "all", label: "All Tiers", test: () => true },
          ...tiers.map((tier) => ({
            value: tier,
            label: tier,
            test: (row: SponsorRow) => row.tier === tier,
          })),
          { value: "none", label: "No Tier", test: (row: SponsorRow) => !row.tier },
        ],
      },
    ],
    sorts: {
      order: (row) => row.sortOrder,
      name: (row) => row.name,
      tier: (row) => row.tier,
    },
    sort: { key: "order", dir: "asc" },
    perPage: 30,
  };
}

export async function loader({ request, params }: Route.LoaderArgs) {
  const { actor, da, edition } = await requireChairEdition(request, params.editionId);
  const sponsors = await da.sponsors.listForEdition(actor, params.editionId);
  const tiers = [...new Set(sponsors.flatMap((sponsor) => (sponsor.tier ? [sponsor.tier] : [])))];
  const { matching: _matching, ...list } = queryList(
    sponsors,
    new URL(request.url),
    specFor(tiers),
  );
  return { edition, tiers, list };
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

type Sponsor = SponsorRow;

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
      <TextField
        id={`tier-${idBase}`}
        label="Tier"
        name="tier"
        type="text"
        list={`tiers-${idBase}`}
        defaultValue={sponsor?.tier ?? ""}
        placeholder="Gold"
      />
      <datalist id={`tiers-${idBase}`}>
        {SPONSOR_TIERS.map((tier) => (
          <option key={tier} value={tier} />
        ))}
      </datalist>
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
  const { edition, tiers, list } = loaderData;
  const actionData = useActionData<typeof action>();
  const status = useActionStatus(actionData);
  const { open, toggle } = useOpenRows();
  const base = `/admin/editions/${edition.id}/sponsors`;

  const columns: ListColumn<Sponsor>[] = [
    {
      key: "name",
      header: "Name",
      sortable: true,
      cell: (sponsor) => (
        <>
          {sponsor.name}
          <span className="sub phone-sub">{sponsor.url}</span>
        </>
      ),
    },
    {
      key: "tier",
      header: "Tier",
      sortable: true,
      phone: "status",
      cell: (sponsor) => (sponsor.tier ? <Pill tone="info">{sponsor.tier}</Pill> : "–"),
    },
    { key: "url", header: "Website", drop: 1, cell: (sponsor) => sponsor.url || "–" },
    {
      key: "order",
      header: "Sort Order",
      sortable: true,
      num: true,
      drop: 2,
      cell: (sponsor) => sponsor.sortOrder,
    },
  ];

  return (
    <AdminPage
      title="Sponsors"
      edition={edition}
      actions={
        <ButtonLink to="#add-sponsor" variant="primary">
          Add a Sponsor
        </ButtonLink>
      }
    >
      <FormStatus status={status} />

      <AdminList
        base={base}
        spec={specFor(tiers)}
        view={list}
        columns={columns}
        caption="Sponsors"
        noun="sponsors"
        searchLabel="Search Sponsors"
        rowName={(sponsor) => sponsor.name}
        rowAction={(sponsor) => (
          <EditToggle
            open={open.has(sponsor.id)}
            onToggle={() => toggle(sponsor.id)}
            subject={sponsor.name}
          />
        )}
        rowDetail={(sponsor) =>
          open.has(sponsor.id) ? (
            <Stack gap={4}>
              <IntentForm
                intent="update"
                fields={{ sponsorId: sponsor.id }}
                submit="Save Sponsor"
                size="sm"
                gap={4}
              >
                <SponsorFields sponsor={sponsor} />
              </IntentForm>
              <div>
                <ConfirmForm
                  intent="remove"
                  fields={{ sponsorId: sponsor.id }}
                  variant="default"
                  confirm={{ title: `Remove ${sponsor.name}?`, action: "Remove Sponsor" }}
                >
                  Remove<span className="cap-sr-only"> {sponsor.name}</span>
                </ConfirmForm>
              </div>
            </Stack>
          ) : null
        }
        empty={<Empty kind="nothing-yet" title="No sponsors yet." />}
      />

      <Panel title="Add a Sponsor" id="add-sponsor">
        <IntentForm intent="create" submit="Add Sponsor" busy="Adding...">
          <SponsorFields />
        </IntentForm>
      </Panel>
    </AdminPage>
  );
}
