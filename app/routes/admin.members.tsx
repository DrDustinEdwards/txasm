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
import { formError, FORM_LIMIT } from "~/lib/form.server";
import { readForm } from "@dustinedwards/site-runtime/body";
import { MEMBERSHIP_KIND_LABELS } from "~/lib/membership-labels";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Members"));
}

type Member = Awaited<
  ReturnType<ReturnType<typeof getDataAccess>["memberships"]["list"]>
>[number] & { id: string; lapsed: boolean };

/** The table's address: ?q=&show=lapsed&sort=&dir=&page= (the old ?show=lapsed links still work). */
const spec: ListSpec<Member> = {
  search: (m) => `${m.name} ${m.institution ?? ""} ${m.email ?? ""} ${m.category ?? ""}`,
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
  const [{ current, lapsed: ended }, memberList] = await Promise.all([
    da.memberships.split(actor),
    da.memberList.memberListSummary(actor),
  ]);
  const members: Member[] = [
    ...current.map((m) => ({ ...m, id: m.personId, lapsed: false })),
    ...ended.map((m) => ({ ...m, id: m.personId, lapsed: true })),
  ];
  const { matching: _matching, ...list } = queryList(members, new URL(request.url), spec);
  return { list, memberList };
}

const n = (value: number) => value.toLocaleString("en-US");

export async function action({ request, context }: Route.ActionArgs) {
  const { actor } = await requireArea(request, "people");
  const da = getDataAccess(context.get(cloudflareContext).env);
  try {
    const intent = String((await readForm(request, FORM_LIMIT)).get("intent") ?? "");
    if (intent === "previewList" || intent === "loadList") {
      const dryRun = intent === "previewList";
      const r = await da.memberList.loadMemberList(actor, { dryRun });
      const would = dryRun ? " would be" : "";
      return {
        ok: [
          dryRun ? "Preview, nothing written:" : "Loaded:",
          `${n(r.byEmail)} lines matched by email, ${n(r.byNameAndSchool)} by name and school,`,
          `${n(r.newPeople)} new people for ${n(r.newPeopleLines)} lines,`,
          `${n(r.toReview)} lines (${n(r.reviewNames)} names) left for Names to Review,`,
          `${n(r.memberships)} memberships${would} written,`,
          `${n(r.addressesAdded)} addresses${would} added.`,
        ].join(" "),
      };
    }
    if (intent !== "rebuild") return { error: "Unknown action." };
    const { written, peopleCreated } = await da.memberships.rebuild(actor);
    return { ok: `${written} memberships written, ${peopleCreated} people added.` };
  } catch (error) {
    return formError(error);
  }
}

export default function AdminMembers({ loaderData }: Route.ComponentProps) {
  const { list, memberList } = loaderData;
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
          {m.meeting || m.category ? <span className="sub">{m.meeting ?? m.category}</span> : null}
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

      {memberList.staged > 0 ? (
        <FormSection
          title="Load the Membership List"
          id="member-list"
          help={`${n(memberList.staged)} lines of the branch's membership list are staged; ${n(memberList.loaded)} are loaded and ${n(memberList.waiting)} wait. Each line joins the person its email is on file for, then the person whose name and school fit, or a new person; a name on file at another school waits on Names to Review. A line is a membership for a year from the day the list was received. Preview writes nothing; loading again adds nothing twice.`}
        >
          <div className="cap-cluster" data-gap="2">
            <Form method="post">
              <input type="hidden" name="intent" value="previewList" />
              <button type="submit" className="cap-btn" disabled={submitting}>
                Preview
              </button>
            </Form>
            <Form method="post">
              <input type="hidden" name="intent" value="loadList" />
              <ConfirmButton
                disabled={submitting || memberList.waiting === 0}
                className="cap-btn"
                confirm={{
                  title: "Load the membership list?",
                  body: [
                    `The ${n(memberList.waiting)} waiting lines are matched to people and become memberships. People are created for names nobody has, and each address is filed as an imported contact, which signs nobody in.`,
                  ],
                  action: "Load Membership List",
                }}
              >
                {submitting ? "Loading..." : "Load Membership List"}
              </ConfirmButton>
            </Form>
          </div>
        </FormSection>
      ) : null}

      <FormSection
        title="Rebuild Memberships From Registrations"
        id="rebuild"
        help="Every registration's membership is written again from the registration, for every meeting. It is safe to run more than once."
      >
        <Form method="post">
          <input type="hidden" name="intent" value="rebuild" />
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
