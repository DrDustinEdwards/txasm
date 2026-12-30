import { schoolsLine } from "~/lib/person-schools";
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
import { getDataAccess, isAdmin } from "~/lib/data-access";
import type { LinkReport } from "~/lib/data-access/people-match";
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
  // The page of people, the count, the staged addresses and their problems side by side rather than one trip after
  // another. The problems are the staged contact addresses that could not be attached, a page at a time (?problems=2):
  // one pass over the staged rows gives the total and the page, and with none staged it is a single read.
  const readPage = (page: number) =>
    da.people.page(actor, {
      q: state.q,
      show: state.filters.show as "all" | "no-email",
      sort: state.sort as "name" | "institution" | "emails" | "added",
      dir: state.dir,
      limit: PER_PAGE,
      offset: (page - 1) * PER_PAGE,
    });
  const [first, all, staged, problems, typed] = await Promise.all([
    readPage(state.page),
    da.people.count(actor, ""),
    da.people.stagedCount(actor),
    da.people.importProblems(actor, parsePage(url.searchParams.get("problems")), PER_PAGE),
    // Filing a typed address is an admin's to do, so only an admin is shown the ones that wait.
    isAdmin(actor) ? da.people.collectEmails(actor) : null,
  ]);
  const paging = pageEnvelope(state.page, PER_PAGE, first.total);
  // The last row of the last page was just removed: the page before it is shown, not an empty table.
  const found =
    first.rows.length === 0 && first.total > 0 ? await readPage(paging.pageCount) : first;
  const problemPaging = pageEnvelope(
    parsePage(url.searchParams.get("problems")),
    PER_PAGE,
    problems.total,
  );
  return {
    list: {
      state: { ...state, page: paging.page },
      counts: { show: found.counts },
      total: found.total,
      all,
      pageCount: paging.pageCount,
      rows: found.rows,
    },
    staged,
    problems,
    typed: typed?.waiting ?? [],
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
    if (intent === "matchAuthors") return { authors: await da.people.linkAuthors(actor) };
    if (intent === "matchAwards") return { awards: await da.people.linkAwardsToAbstracts(actor) };
    if (intent === "attachImported")
      return { imported: await da.people.attachImportedAddresses(actor) };
    if (intent === "collectEmails")
      return { emails: await da.people.collectEmails(actor, form.getAll("email").map(String)) };
  } catch (error) {
    return formError(error);
  }
  return { error: "Unknown action." };
}

/** What one matching run did, with the names it left to review. */
function LinkResult({ report }: { report: LinkReport }) {
  return (
    <Stack gap={3}>
      <p>
        {report.created} people created, {report.linked} names linked, {report.skipped} left alone
        for an initial-only first name, {report.toReview} to review.{" "}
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
  );
}

export default function AdminPeople({ loaderData }: Route.ComponentProps) {
  const { list } = loaderData;
  const { staged, problems, typed, problemPage, problemPageCount } = loaderData;
  const actionData = useActionData<typeof action>();
  const navigation = useNavigation();
  const submitting = navigation.state === "submitting";
  const status = useActionStatus(actionData);
  const report = actionData && "report" in actionData ? actionData.report : null;
  const authors = actionData && "authors" in actionData ? actionData.authors : null;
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
          <span className="sub phone-sub">{schoolsLine(row)}</span>
        </>
      ),
    },
    {
      key: "institution",
      header: "Institution",
      sortable: true,
      cell: (row) => schoolsLine(row) || "–",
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
        defaultOpen={Boolean(report || authors || awards || emails || imported || problems.total)}
      >
        <Stack gap={6}>
          <Stack as="section" gap={3} aria-labelledby="match-heading">
            <Title as="h3" size={5} id="match-heading">
              Match Officers, Awardees, and Mentors
            </Title>
            <Stack as={Form} method="post" gap={4}>
              <input type="hidden" name="intent" value="match" />
              <ConfirmButton
                disabled={submitting}
                className="cap-btn"
                data-variant="primary"
                confirm={{
                  title: "Match officers, awardees, and mentors to people?",
                  body: [
                    "Names on the Branch Officers and Awards pages are linked to people, and a person is created for a name with none. Names that might be the same person are listed for review, not merged.",
                  ],
                  action: "Match Names",
                }}
              >
                {submitting ? "Matching..." : "Match Names"}
              </ConfirmButton>
            </Stack>
            {report ? <LinkResult report={report} /> : null}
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
                {typed.map((line) => (
                  <input
                    key={line.email}
                    type="hidden"
                    name="email"
                    value={`${line.personId}:${line.email}`}
                  />
                ))}
                {typed.length > 0 ? (
                  <ConfirmButton
                    name="intent"
                    value="collectEmails"
                    disabled={submitting}
                    className="cap-btn"
                    confirm={{
                      title: "Collect emails for sign-in?",
                      body: [
                        "These emails were typed on officer and meeting role lines. Whoever signs in with one sees that person's record, so check each one.",
                        ...typed.map((line) => `${line.name}: ${line.email}`),
                      ],
                      action: "Collect Emails",
                    }}
                  >
                    Collect {typed.length} {typed.length === 1 ? "Email" : "Emails"} for Sign-In
                  </ConfirmButton>
                ) : null}
              </div>
            </Stack>
            {authors ? <LinkResult report={authors} /> : null}
            {emails ? (
              <p>
                {emails.waiting.length}{" "}
                {emails.waiting.length === 1 ? "address was" : "addresses were"} put on file for
                sign-in.
              </p>
            ) : null}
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
