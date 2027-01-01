import { RUBRIC_KINDS } from "~/lib/rubrics";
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
import { abstractLinkLabel, RowTitle } from "~/components/member-parts";
import "~/styles/member.css";
import type { Route } from "./+types/submit.$slug";
import { pageTitle } from "~/lib/site-meta";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { requireActor } from "~/lib/auth.server";
import { authorMayEdit, orNotFound, getDataAccess, submissionWindow } from "~/lib/data-access";
import { formatDeadline } from "~/lib/format";
import { formError } from "~/lib/form.server";
import { ABSTRACT_STATUS_LABELS, ABSTRACT_STATUS_TONE } from "~/lib/vocab";
import { submissionClosedLine } from "~/lib/window-notices";

export const handle = { hydrate: true };

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Submit an Abstract"));
}

export async function loader({ request, context, params }: Route.LoaderArgs) {
  const { actor } = await requireActor(request);
  const { env } = context.get(cloudflareContext);
  const da = getDataAccess(env);

  const edition = await orNotFound(da.editions.getForMember(actor, params.slug));

  const window = submissionWindow(edition);
  const notYet = window === "notYet";
  const closed = window === "closed";
  const open = window === "open";

  const mine = await da.abstracts.listMine(actor, edition.id);
  const wordLimit = await da.abstracts.wordLimit(edition.id);
  const rubric = await da.judging.publicRubric(edition.id);

  return {
    edition: {
      slug: edition.slug,
      name: edition.name,
      status: edition.status,
      submissionOpensAt: edition.submissionOpensAt,
      submissionDeadline: edition.submissionDeadline,
    },
    open,
    notYet,
    closed,
    rubric,
    mine: mine.map((abstract) => ({
      ...abstract,
      editable: authorMayEdit(edition, abstract.status),
    })),
    wordLimit,
  };
}

export async function action({ request, context, params }: Route.ActionArgs) {
  const { actor } = await requireActor(request);
  const { env } = context.get(cloudflareContext);
  const da = getDataAccess(env);

  const edition = await orNotFound(da.editions.getForMember(actor, params.slug));

  if (await overLimit(env, `draft:${actor.userId}`, RATES.draft)) return { error: TOO_MANY };
  try {
    // A draft nothing was ever written in is opened again, so leaving the form does not pile up empty ones.
    const empty = (await da.abstracts.listMine(actor, edition.id)).find(
      (a) => a.status === "draft" && !a.title && !a.bodyText && !a.categoryId && !a.level,
    );
    if (empty) return redirect(`/abstracts/${empty.id}/edit`);
    const created = await da.abstracts.create(actor, {
      editionId: edition.id,
      title: "",
    });
    return redirect(`/abstracts/${created.id}/edit`);
  } catch (error) {
    return formError(error);
  }
}

export default function SubmitStart({ loaderData }: Route.ComponentProps) {
  const { edition, open, notYet, closed, mine, wordLimit, rubric } = loaderData;
  const actionData = useActionData<typeof action>();
  const navigation = useNavigation();
  const submitting = navigation.state === "submitting";
  const status = useActionStatus(actionData);
  const when = (date: Date) => formatDeadline(date) ?? "";

  return (
    <div className="member-page">
      <div className="member-head">
        <Title as="h1" size={2}>
          Submit an Abstract
        </Title>
        <p>
          <strong>{edition.name}</strong>
          {open && edition.submissionDeadline
            ? `. Deadline ${formatDeadline(edition.submissionDeadline)}`
            : null}
        </p>
      </div>

      <FormStatus status={status} />

      {notYet ? <Banner tone="info">{submissionClosedLine(edition, "notYet", when)}</Banner> : null}

      {closed ? <Banner tone="warn">{submissionClosedLine(edition, "closed", when)}</Banner> : null}

      {mine.length > 0 ? (
        <section aria-labelledby="mine-h" className="member-section">
          <header>
            <Title as="h2" size={4} id="mine-h">
              Your Abstracts for This Meeting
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
                  {abstract.status === "draft" && !open ? (
                    <Text as="span" size="small" tone="muted">
                      Never submitted.
                    </Text>
                  ) : null}
                </div>
                <div className="member-row-side">
                  <Pill tone={ABSTRACT_STATUS_TONE[abstract.status]}>
                    {ABSTRACT_STATUS_LABELS[abstract.status]}
                  </Pill>
                  <Link to={`/abstracts/${abstract.id}/edit`}>
                    {abstractLinkLabel(abstract.status, abstract.editable)}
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
        <Panel title={mine.length > 0 ? "Submit Another Abstract" : "Before You Start"}>
          <Stack gap={4}>
            <p>Have these ready. Nothing reaches the reviewers until you press Submit.</p>
            <ul className="member-bullets">
              <li>
                A title and the abstract text, up to <strong>{wordLimit} words</strong>.
              </li>
              <li>Each author&rsquo;s name and email, and the institution they belong to.</li>
              <li>Your level (for example graduate or faculty) and a topic.</li>
              <li>Students: your faculty mentor&rsquo;s name and email, if you have one.</li>
            </ul>
            {rubric.length > 0 ? (
              <div>
                <Title as="h3" size={4}>
                  How Student Awards Are Scored
                </Title>
                {RUBRIC_KINDS.map((kind) => {
                  const items = rubric.filter((item) => item.rubric === kind);
                  return items.length === 0 ? null : (
                    <Stack gap={2} key={kind}>
                      <strong>{kind === "poster" ? "Posters" : "Talks"}</strong>
                      <ul className="member-bullets">
                        {items.map((item) => (
                          <li key={item.id}>
                            <strong>{item.label}</strong>
                            {item.description ? `: ${item.description}` : null}
                          </li>
                        ))}
                      </ul>
                    </Stack>
                  );
                })}
              </div>
            ) : null}
            <Text size="small" tone="muted">
              Your abstract and its author names stay in the meeting archive for good. Deleting your
              account later does not remove them.
            </Text>
            <Form method="post">
              <button
                type="submit"
                disabled={submitting}
                className="cap-btn"
                data-variant={mine.some((a) => a.status === "draft") ? "secondary" : "primary"}
              >
                {submitting ? "Starting..." : "Start a New Abstract"}
              </button>
            </Form>
          </Stack>
        </Panel>
      ) : null}
    </div>
  );
}
