import { ConfirmButton } from "~/components/confirm-button";
import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { Stack } from "capsomer/react/stack";
import { Disclosure } from "capsomer/react/disclosure";
import { Empty } from "capsomer/react/empty";
import { Pill } from "capsomer/react/status";
import { Text, Title } from "capsomer/react/text";
import "capsomer/disclosure.css";
import "~/styles/admin-pages.css";
import { ButtonLink, Link, routerRenderLink } from "capsomer/react/link";
import { Pagination, pageEnvelope, pageHref, parsePage } from "capsomer/react/pagination";
import { formatDate } from "capsomer/behavior/time";
import "capsomer/pagination.css";
import { Form, useActionData, useNavigation } from "react-router";
import type { Route } from "./+types/admin.people";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { requireArea } from "~/lib/auth.server";
import { getDataAccess } from "~/lib/data-access";
import { AdminPage } from "~/components/admin-page";
import { AdminList, type AdminListColumn } from "~/components/admin-list";
import { PageMenu } from "~/components/page-menu";
import { DATE_MEDIUM } from "~/lib/format";
import { readListState, type ListShape } from "capsomer/behavior/admin-list";
import { pageTitle } from "~/lib/site-meta";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { readForm } from "@dustinedwards/site-runtime/body";
import { formError, FORM_LIMIT } from "~/lib/form.server";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "People"));
}

const PER_PAGE = 50;

/** The People table's address: ?q=&show=&sort=&dir=&page=. The database reads it (da.people.page). */
const spec = {
  search: true,
  filters: [
    {
      key: "show",
      label: "Show",
      options: [
        { value: "all", label: "Everyone" },
        { value: "hidden", label: "Hidden" },
        { value: "no-email", label: "No Email" },
      ],
    },
  ],
  sorts: { name: true, institution: true, emails: true, added: true },
  sort: { key: "name", dir: "asc" },
  perPage: PER_PAGE,
} as const satisfies ListShape;

export async function loader({ request, context }: Route.LoaderArgs) {
  const { actor } = await requireArea(request, "people");
  const da = getDataAccess(context.get(cloudflareContext).env);
  const url = new URL(request.url);
  const state = readListState(url, spec);
  const found = await da.people.page(actor, {
    q: state.q,
    show: state.filters.show as "all" | "hidden" | "no-email",
    sort: state.sort as "name" | "institution" | "emails" | "added",
    dir: state.dir,
    limit: PER_PAGE,
    offset: (state.page - 1) * PER_PAGE,
  });
  const paging = pageEnvelope(state.page, PER_PAGE, found.total);
  // The staged contact addresses that could not be attached, a page at a time (?problems=2).
  const staged = await da.people.stagedCount(actor);
  const problemPaging = pageEnvelope(
    parsePage(url.searchParams.get("problems")),
    PER_PAGE,
    staged ? (await da.people.importProblems(actor, 1, 1)).total : 0,
  );
  return {
    list: {
      state: { ...state, page: paging.page },
      counts: { show: found.counts },
      total: found.total,
      all: await da.people.count(actor, ""),
      pageCount: paging.pageCount,
      rows: found.rows,
    },
    staged,
    problems: staged
      ? await da.people.importProblems(actor, problemPaging.page, PER_PAGE)
      : { total: 0, problems: [] },
    problemPage: problemPaging.page,
    problemPageCount: problemPaging.pageCount,
  };
}

export async function action({ request, context }: Route.ActionArgs) {
  const { actor } = await requireArea(request, "people");
  const da = getDataAccess(context.get(cloudflareContext).env);
  const form = await readForm(request, FORM_LIMIT);
  try {
    const intent = String(form.get("intent") ?? "");
    if (intent === "match") return { report: await da.people.linkOfficersAndAwardees(actor) };
    if (intent === "matchAuthors") return { report: await da.people.linkAuthors(actor) };
    if (intent === "matchAwards") return { awards: await da.people.linkAwardsToAbstracts(actor) };
    if (intent === "attachImported")
      return { imported: await da.people.attachImportedAddresses(actor) };
    if (intent === "collectEmails") return { emails: await da.people.collectEmails(actor) };
  } catch (error) {
    return formError(error);
  }
  return { error: "Unknown action." };
}

export default function AdminPeople({ loaderData }: Route.ComponentProps) {
  const { list } = loaderData;
  const { staged, problems, problemPage, problemPageCount } = loaderData;
  const actionData = useActionData<typeof action>();
  const navigation = useNavigation();
  const submitting = navigation.state === "submitting";
  const status = useActionStatus(actionData);
  const report = actionData && "report" in actionData ? actionData.report : null;
  const awards = actionData && "awards" in actionData ? actionData.awards : null;
  const emails = actionData && "emails" in actionData ? actionData.emails : null;
  const imported = actionData && "imported" in actionData ? actionData.imported : null;

  const columns: AdminListColumn<(typeof list.rows)[number]>[] = [
    {
      key: "name",
      header: "Name",
      sortable: true,
      cell: (row) => (
        <>
          <Link to={`/admin/people/${row.id}`}>{row.displayName}</Link>
          <span className="sub phone-sub">{row.institution}</span>
        </>
      ),
    },
    {
      key: "institution",
      header: "Institution",
      sortable: true,
      cell: (row) => row.institution ?? "–",
    },
    {
      key: "emails",
      header: "Emails",
      sortable: true,
      num: true,
      drop: 1,
      cell: (row) => (row.emails > 0 ? row.emails : "None"),
    },
    {
      key: "added",
      header: "Added",
      sortable: true,
      drop: 1,
      cell: (row) => formatDate(row.createdAt, DATE_MEDIUM),
    },
    ...(list.rows.some((row) => row.hidden)
      ? [
          {
            key: "status",
            header: "Status",
            phone: "status" as const,
            cell: (row: (typeof list.rows)[number]) =>
              row.hidden ? <Pill tone="muted">Hidden</Pill> : null,
          },
        ]
      : []),
  ];

  return (
    <AdminPage
      title="People"
      actions={
        <>
          <ButtonLink to="/admin/people/review">Names to Review</ButtonLink>
          <PageMenu items={[{ label: "School Names", href: "/admin/people/schools" }]} />
        </>
      }
    >
      <FormStatus status={status} />

      <AdminList
        base="/admin/people"
        spec={spec}
        view={list}
        columns={columns}
        caption="People"
        noun="people"
        searchLabel="Search People"
        rowName={(row) => row.displayName}
        empty={<Empty kind="nothing-yet" title="No people yet." />}
      />

      <Disclosure
        summary="Match Names and Link Records"
        size="sm"
        marker="triangle"
        defaultOpen={Boolean(report || awards || emails || imported || problems.total)}
      >
        <Stack gap={6}>
          <Stack as="section" gap={3} aria-labelledby="match-heading">
            <Title as="h3" size={5} id="match-heading">
              Match Officers, Awardees and Mentors
            </Title>
            <Stack as={Form} method="post" gap={4}>
              <input type="hidden" name="intent" value="match" />
              <ConfirmButton
                disabled={submitting}
                className="cap-btn"
                data-variant="primary"
                confirm={{
                  title: "Match officers, awardees and mentors to people?",
                  body: [
                    "Names on the Branch Officers and Awards pages are linked to people, and a person is created for a name with none. Names that might be the same person are listed for review, not merged.",
                  ],
                  action: "Match Names",
                }}
              >
                {submitting ? "Matching..." : "Match Names"}
              </ConfirmButton>
            </Stack>
            {report ? (
              <Stack gap={3}>
                <p>
                  {report.created} people created, {report.linked} names linked, {report.skipped}{" "}
                  left alone for an initial-only first name, {report.toReview} to review.{" "}
                  {report.toReview > 0 ? <Link to="/admin/people/review">See Them All</Link> : null}
                </p>
                <ul className="cap-stack" data-gap="2">
                  {report.suggestions.map((s, i) => (
                    <li key={i} className="small">
                      <strong>{s.names.join(" and ")}</strong> ({s.reason}
                      {s.institutions.length > 0 ? `: ${s.institutions.join("; ")}` : ""})
                    </li>
                  ))}
                </ul>
              </Stack>
            ) : null}
          </Stack>

          <Stack as="section" gap={3} aria-labelledby="authors-heading">
            <Title as="h3" size={5} id="authors-heading">
              Match Abstract Authors and Awards
            </Title>
            <Stack as={Form} method="post" gap={4}>
              <div className="cap-cluster">
                <ConfirmButton
                  name="intent"
                  value="matchAuthors"
                  disabled={submitting}
                  className="cap-btn"
                  confirm={{
                    title: "Match abstract authors to people?",
                    body: [
                      "Every author name on every abstract is linked to a person, and a person is created for a name with none.",
                    ],
                    action: "Match Authors",
                  }}
                >
                  Match Authors
                </ConfirmButton>
                <ConfirmButton
                  name="intent"
                  value="matchAwards"
                  disabled={submitting}
                  className="cap-btn"
                  confirm={{
                    title: "Link awards to abstracts?",
                    body: [
                      "Each award recipient is linked to the abstract it matches. A recipient that matches more than one abstract is left alone.",
                    ],
                    action: "Link Awards",
                  }}
                >
                  Link Awards to Abstracts
                </ConfirmButton>
                <button
                  type="submit"
                  name="intent"
                  value="collectEmails"
                  disabled={submitting}
                  className="cap-btn"
                >
                  Collect Emails for Sign-In
                </button>
              </div>
            </Stack>
            {emails ? <p>{emails.onFile} addresses on file for sign-in.</p> : null}
            {awards ? (
              <p>
                {awards.linked} awards linked to their abstract, {awards.ambiguous} matched more
                than one, {awards.unmatched} matched none.
              </p>
            ) : null}
          </Stack>

          <Stack as="section" gap={3} aria-labelledby="imported-heading">
            <Title as="h3" size={5} id="imported-heading">
              Imported Addresses
            </Title>
            {staged === 0 ? (
              <Text tone="muted">No imported addresses are waiting.</Text>
            ) : (
              <Stack as={Form} method="post" gap={4}>
                <input type="hidden" name="intent" value="attachImported" />
                <div>
                  <ConfirmButton
                    disabled={submitting}
                    className="cap-btn"
                    data-variant="primary"
                    confirm={{
                      title: `Attach ${staged} imported ${staged === 1 ? "address" : "addresses"}?`,
                      body: [
                        "Each address is attached to the person it belongs to, and a person is created where there is none. Addresses that cannot be placed are listed below.",
                      ],
                      action: "Attach Addresses",
                    }}
                  >
                    {submitting ? "Attaching..." : "Attach Imported Addresses"}
                  </ConfirmButton>
                </div>
              </Stack>
            )}
            {imported ? (
              <p>
                {imported.attached} attached ({imported.created} as new people), {imported.updated}{" "}
                updated, {imported.unchanged} already on file, {imported.unmatched} unmatched,{" "}
                {imported.conflicts} conflicts.
              </p>
            ) : null}
            {problems.total > 0 ? (
              <>
                <ul className="divided" aria-label="Addresses Not Attached">
                  {problems.problems.map(({ row, kind, reason }) => (
                    <li key={row.id} className="row-pad">
                      <strong>
                        {row.givenName} {row.familyName}
                      </strong>{" "}
                      {row.email}{" "}
                      <Pill tone={kind === "conflict" ? "warn" : "muted"}>
                        {kind === "conflict" ? "Conflict" : "Unmatched"}
                      </Pill>{" "}
                      <Text as="span" size="small" tone="muted">
                        {reason} {row.eventLabel}, {row.abstractTitle}
                      </Text>
                    </li>
                  ))}
                </ul>
                <Pagination
                  page={problemPage}
                  pageCount={problemPageCount}
                  total={problems.total}
                  perPage={PER_PAGE}
                  noun="addresses"
                  hrefFor={(n) => pageHref("/admin/people", {}, n, { param: "problems" })}
                  label="Addresses not attached pages"
                  renderLink={routerRenderLink}
                />
              </>
            ) : null}
          </Stack>
        </Stack>
      </Disclosure>
    </AdminPage>
  );
}
