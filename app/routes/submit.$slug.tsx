import { overLimit, RATES, TOO_MANY } from "~/lib/rate-limits.server";
import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { Text, Title } from "capsomer/react/text";
import { Stack } from "capsomer/react/stack";
import { Form, redirect, useActionData, useNavigation } from "react-router";
import { Banner } from "capsomer/react/banner";
import { Link } from "capsomer/react/link";
import { plainTitle } from "~/lib/a11y-names";
import { Panel } from "capsomer/react/panel";
import { Pill } from "capsomer/react/status";
import { RowTitle } from "~/components/member-parts";
import "~/styles/member.css";
import type { Route } from "./+types/submit.$slug";
import { pageTitle } from "~/lib/site-meta";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { requireActor } from "~/lib/auth.server";
import { orNotFound, getDataAccess, submissionWindow } from "~/lib/data-access";
import { DATE_TIME } from "~/lib/format";
import { formError } from "~/lib/form.server";
import { formatDate } from "capsomer/behavior/time";
import { ABSTRACT_STATUS_LABELS } from "~/lib/vocab";

export const handle = { hydrate: true };

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Submit an abstract"));
}

export async function loader({ request, context, params }: Route.LoaderArgs) {
  const { actor } = await requireActor(request);
  const { env } = context.get(cloudflareContext);
  const da = getDataAccess(env);

  const edition = await orNotFound(da.editions.get(params.slug));

  const window = submissionWindow(edition);
  const notYet = window === "notYet";
  const closed = window === "closed";
  const open = window === "open";

  const mine = await da.abstracts.listMine(actor, edition.id);
  const wordLimit = await da.abstracts.wordLimit(edition.id);

  return {
    edition: {
      slug: edition.slug,
      name: edition.name,
      submissionOpensAt: edition.submissionOpensAt,
      submissionDeadline: edition.submissionDeadline,
    },
    open,
    notYet,
    closed,
    mine,
    wordLimit,
  };
}

export async function action({ request, context, params }: Route.ActionArgs) {
  const { actor } = await requireActor(request);
  const { env } = context.get(cloudflareContext);
  const da = getDataAccess(env);

  const edition = await orNotFound(da.editions.get(params.slug));

  if (await overLimit(env, `draft:${actor.userId}`, RATES.draft)) return { error: TOO_MANY };
  try {
    const created = await da.abstracts.create(actor, {
      editionId: edition.id,
      title: "",
    });
    return redirect(`/abstracts/${created.id}/edit`);
  } catch (error) {
    return formError(error);
  }
}

const STATUS_TONE = {
  draft: "warn",
  submitted: "ok",
  under_review: "ok",
  accepted: "ok",
  rejected: "crit",
  withdrawn: "nodata",
} as const;

export default function SubmitStart({ loaderData }: Route.ComponentProps) {
  const { edition, open, notYet, closed, mine, wordLimit } = loaderData;
  const actionData = useActionData<typeof action>();
  const navigation = useNavigation();
  const submitting = navigation.state === "submitting";
  const status = useActionStatus(actionData);

  return (
    <div className="member-page">
      <div className="member-head">
        <Title as="h1" size={2}>
          Submit an abstract
        </Title>
        <p>
          For the <strong>{edition.name}</strong>.{" "}
          {open && edition.submissionDeadline
            ? `Open until ${formatDate(edition.submissionDeadline, DATE_TIME)}.`
            : null}
        </p>
      </div>

      <FormStatus status={status} />

      {notYet ? (
        <Banner tone="info">
          {edition.submissionOpensAt
            ? `Submission opens ${formatDate(edition.submissionOpensAt, DATE_TIME)}.`
            : "Submission is not open yet."}
        </Banner>
      ) : null}

      {closed ? (
        <Banner tone="warn">
          The submission deadline
          {edition.submissionDeadline
            ? ` was ${formatDate(edition.submissionDeadline, DATE_TIME)}`
            : " has passed"}
          . New abstracts are not being taken.
        </Banner>
      ) : null}

      {mine.length > 0 ? (
        <section aria-labelledby="mine-h" className="member-section">
          <header>
            <Title as="h2" size={4} id="mine-h">
              Your abstracts for this meeting
            </Title>
          </header>
          <ul className="member-rows">
            {mine.map((abstract) => (
              <li key={abstract.id}>
                <div className="member-row-main">
                  <RowTitle
                    to={`/abstracts/${abstract.id}/edit`}
                    html={abstract.title}
                    fallback="Untitled draft"
                  />
                </div>
                <div className="member-row-side">
                  <Pill tone={STATUS_TONE[abstract.status]}>
                    {ABSTRACT_STATUS_LABELS[abstract.status]}
                  </Pill>
                  <Link to={`/abstracts/${abstract.id}/edit`}>
                    {abstract.status === "draft" ? "Continue" : "View or edit"}
                    <span className="cap-sr-only">
                      {" "}
                      {plainTitle(abstract.title, "untitled draft")}
                    </span>
                  </Link>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {open ? (
        <Panel title={mine.length > 0 ? "Submit another abstract" : "Before you start"}>
          <Stack gap={4}>
            <p>
              Have these ready. You can save a draft and come back; nothing reaches the reviewers
              until you press Submit.
            </p>
            <ul className="member-bullets">
              <li>
                A title and the abstract text, up to <strong>{wordLimit} words</strong>.
              </li>
              <li>Each author&rsquo;s name and email, and the institution they belong to.</li>
              <li>Your level (for example graduate or faculty) and a topic.</li>
              <li>Students: your faculty mentor&rsquo;s name and email, if you have one.</li>
            </ul>
            <Text size="small" tone="muted">
              Your abstract and its author names stay in the Meeting archive for good. Deleting your
              account later does not remove them.
            </Text>
            <Form method="post">
              <button
                type="submit"
                disabled={submitting}
                className="cap-btn"
                data-variant={mine.some((a) => a.status === "draft") ? "secondary" : "primary"}
              >
                {submitting ? "Starting..." : "Start a new abstract"}
              </button>
            </Form>
          </Stack>
        </Panel>
      ) : null}
    </div>
  );
}
