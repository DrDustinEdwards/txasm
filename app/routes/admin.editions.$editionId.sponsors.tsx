import { AdminForm } from "~/components/admin-form";
import {
  AddPanel,
  FormSection,
  useAddPanel,
  useEditPanels,
  PanelButton,
} from "~/components/form-layout";
import { errorFor, fieldErrorsOf, type FieldError } from "~/lib/field-errors";
import { requireFields } from "~/lib/admin-form.server";
import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { TextField } from "capsomer/react/field";
import { useActionData } from "react-router";
import { Stack } from "capsomer/react/stack";
import { Empty } from "capsomer/react/empty";
import { Pill } from "capsomer/react/status";
import { AdminList, type AdminListColumn } from "~/components/admin-list";
import { EditToggle } from "~/components/row-edit";
import { queryList, type ListSpec } from "capsomer/behavior/admin-list";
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
          // Prefixed, so a tier an organizer named "all" or "none" is not taken for the two choices around it.
          ...tiers.map((tier) => ({
            value: `t:${tier}`,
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
    create: () => {
      requireFields(form, { name: "the sponsor's name" }, "-new");
      return da.sponsors.create(actor, { editionId: params.editionId, ...readInput(form) });
    },
    update: () => {
      requireFields(form, { name: "the sponsor's name" }, `-${id}`);
      return da.sponsors.update(actor, id, readInput(form));
    },
  });
}

type Sponsor = SponsorRow;

function SponsorFields({ sponsor, errors }: { sponsor?: Sponsor; errors: FieldError[] }) {
  const idBase = sponsor ? sponsor.id : "new";
  const nameId = `name-${idBase}`;
  return (
    <FormSection>
      <TextField
        id={nameId}
        label="Name"
        name="name"
        type="text"
        required
        defaultValue={sponsor?.name ?? ""}
        error={errorFor(errors, nameId)}
      />
      <TextField
        id={`tier-${idBase}`}
        label="Tier"
        name="tier"
        type="text"
        list={`tiers-${idBase}`}
        defaultValue={sponsor?.tier ?? ""}
      />
      <datalist id={`tiers-${idBase}`}>
        {SPONSOR_TIERS.map((tier) => (
          <option key={tier} value={tier} />
        ))}
      </datalist>
      <TextField
        id={`url-${idBase}`}
        label="Website"
        name="url"
        type="url"
        defaultValue={sponsor?.url ?? ""}
        help="Starts with https://"
      />
      <SortOrderField
        id={`sort-${idBase}`}
        defaultValue={sponsor?.sortOrder}
        help="Sponsors are listed lowest number first."
      />
    </FormSection>
  );
}

export default function Sponsors({ loaderData }: Route.ComponentProps) {
  const { edition, tiers, list } = loaderData;
  const actionData = useActionData<typeof action>();
  const status = useActionStatus(actionData);
  const { open, toggle } = useEditPanels(actionData);
  const add = useAddPanel(actionData, "create");
  const errors = fieldErrorsOf(actionData);
  const base = `/admin/editions/${edition.id}/sponsors`;

  const columns: AdminListColumn<Sponsor>[] = [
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
        <PanelButton panel={add} primary>
          Add Sponsor
        </PanelButton>
      }
    >
      <FormStatus status={status} />

      <AddPanel open={add.open} title="Add Sponsor" id="add-sponsor">
        <AdminForm
          intent="create"
          submit="Add Sponsor"
          busy="Adding..."
          onCancel={add.hide}
          errors={errors}
          scope="-new"
          post={actionData}
        >
          <SponsorFields errors={errors} />
        </AdminForm>
      </AddPanel>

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
            <Stack gap={6}>
              <AdminForm
                intent="update"
                fields={{ sponsorId: sponsor.id }}
                submit="Save Sponsor"
                busy="Saving..."
                onCancel={() => toggle(sponsor.id)}
                errors={errors}
                scope={`-${sponsor.id}`}
                post={actionData}
              >
                <SponsorFields sponsor={sponsor} errors={errors} />
              </AdminForm>
              <div>
                <ConfirmForm
                  intent="remove"
                  fields={{ sponsorId: sponsor.id }}
                  variant="default"
                  confirm={{
                    title: `Remove ${sponsor.name}?`,
                    body: ["The sponsor is taken off this meeting's sponsors page."],
                    action: "Remove Sponsor",
                  }}
                >
                  Remove<span className="cap-sr-only"> {sponsor.name}</span>
                </ConfirmForm>
              </div>
            </Stack>
          ) : null
        }
        empty={<Empty kind="nothing-yet" title="No sponsors yet." />}
      />
    </AdminPage>
  );
}
