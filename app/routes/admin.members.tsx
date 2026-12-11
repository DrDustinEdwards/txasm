import { ConfirmButton } from "~/components/confirm-button";
import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { AdminList, type AdminListColumn } from "~/components/admin-list";
import { PageMenu } from "~/components/page-menu";
import { FormSection } from "~/components/form-layout";
import { queryList, type ListSpec } from "capsomer/behavior/admin-list";
import { Link } from "capsomer/react/link";
import { Empty } from "capsomer/react/empty";
import { Pill } from "capsomer/react/status";
import { formatDate } from "capsomer/behavior/time";
import { DATE_MEDIUM } from "~/lib/format";
import { Form, useActionData, useNavigation } from "react-router";
import type { Route } from "./+types/admin.members";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { requireArea } from "~/lib/auth.server";
import { getDataAccess } from "~/lib/data-access";
import { AdminPage } from "~/components/admin-page";
import { pageTitle } from "~/lib/site-meta";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { formError } from "~/lib/form.server";
import { MEMBERSHIP_KIND_LABELS } from "~/lib/vocab";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Members"));
}

type Member = Awaited<
  ReturnType<ReturnType<typeof getDataAccess>["memberships"]["list"]>
>[number] & { id: string; lapsed: boolean };

/** The table's address: ?q=&show=lapsed&sort=&dir=&page= (the old ?show=lapsed links still work). */
const spec: ListSpec<Member> = {
  search: (m) => `${m.name} ${m.institution ?? ""} ${m.email ?? ""}`,
  filters: [
    {
      key: "show",
      label: "Show",
      options: [
        { value: "current", label: "Current", test: (m) => !m.lapsed },
        { value: "lapsed", label: "Lapsed", test: (m) => m.lapsed },
      ],
    },
  ],
  sorts: {
    name: (m) => m.name,
    institution: (m) => m.institution,
    kind: (m) => m.kind,
    until: (m) => m.endsAt.getTime(),
  },
  sort: { key: "name", dir: "asc" },
  perPage: 50,
};

export async function loader({ request, context }: Route.LoaderArgs) {
  const { actor } = await requireArea(request, "people");
  const da = getDataAccess(context.get(cloudflareContext).env);
  const [current, ended] = await Promise.all([
    da.memberships.list(actor, { lapsed: false }),
    da.memberships.list(actor, { lapsed: true }),
  ]);
  const members: Member[] = [
    ...current.map((m) => ({ ...m, id: m.personId, lapsed: false })),
    ...ended.map((m) => ({ ...m, id: m.personId, lapsed: true })),
  ];
  const { matching: _matching, ...list } = queryList(members, new URL(request.url), spec);
  return { list };
}

export async function action({ request, context }: Route.ActionArgs) {
  const { actor } = await requireArea(request, "people");
  const da = getDataAccess(context.get(cloudflareContext).env);
  try {
    const { written, peopleCreated } = await da.memberships.rebuild(actor);
    return { ok: `${written} memberships written, ${peopleCreated} people added.` };
  } catch (error) {
    return formError(error);
  }
}

export default function AdminMembers({ loaderData }: Route.ComponentProps) {
  const { list } = loaderData;
  type Row = (typeof list.rows)[number];
  const status = useActionStatus(useActionData<typeof action>());
  const submitting = useNavigation().state === "submitting";
  const lapsed = list.state.filters.show === "lapsed";

  const columns: AdminListColumn<Row>[] = [
    {
      key: "name",
      header: "Name",
      sortable: true,
      cell: (m) => (
        <>
          <Link to={`/admin/people/${m.personId}`}>{m.name}</Link>
          <span className="sub phone-sub">{m.institution ?? m.email}</span>
        </>
      ),
    },
    {
      key: "institution",
      header: "Institution",
      sortable: true,
      drop: 1,
      cell: (m) => m.institution ?? "–",
    },
    { key: "email", header: "Email", drop: 2, cell: (m) => m.email ?? "–" },
    {
      key: "kind",
      header: "Kind",
      sortable: true,
      drop: 1,
      cell: (m) => (
        <>
          {MEMBERSHIP_KIND_LABELS[m.kind]}
          {m.meeting ? <span className="sub">{m.meeting}</span> : null}
        </>
      ),
    },
    {
      key: "until",
      header: lapsed ? "Ended" : "Until",
      sortable: true,
      phone: "status",
      cell: (m) => (
        <Pill tone={m.lapsed ? "muted" : "ok"}>{formatDate(m.endsAt, DATE_MEDIUM)}</Pill>
      ),
    },
  ];

  return (
    <AdminPage
      title="Members"
      actions={
        <PageMenu
          items={[
            {
              label: "Download Spreadsheet",
              href: `/admin/members/export${lapsed ? "?show=lapsed" : ""}`,
            },
          ]}
        />
      }
    >
      <FormStatus status={status} />

      <AdminList
        base="/admin/members"
        spec={spec}
        view={list}
        columns={columns}
        caption="Members"
        noun="members"
        searchLabel="Search Members"
        rowName={(m) => m.name}
        empty={<Empty kind="nothing-yet" title="No members yet." />}
      />

      <FormSection
        title="Rebuild Memberships From Registrations"
        id="rebuild"
        help="Every registration's membership is written again from the registration, for every meeting. It is safe to run more than once."
      >
        <Form method="post">
          <ConfirmButton
            disabled={submitting}
            className="cap-btn"
            confirm={{
              title: "Rebuild every membership?",
              body: [
                "Every registration's membership is written again from the registration, for every meeting. It is safe to run more than once, and it can create people records for registrants who have none.",
              ],
              action: "Rebuild Memberships",
            }}
          >
            {submitting ? "Rebuilding..." : "Rebuild Memberships"}
          </ConfirmButton>
        </Form>
      </FormSection>
    </AdminPage>
  );
}
