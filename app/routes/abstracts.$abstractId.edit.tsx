import { Stack } from "capsomer/react/stack";
import { notifyAbstract } from "~/lib/notify.server";
import { Title } from "capsomer/react/text";
import { useState } from "react";
import { Form, redirect, useActionData, useNavigation } from "react-router";
import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { Link, routerRenderLink } from "capsomer/react/link";
import { Breadcrumb } from "capsomer/react/breadcrumb";
import { Pill } from "capsomer/react/status";
import "capsomer/breadcrumb.css";
import "capsomer/danger-zone.css";
import "~/styles/member.css";
import type { Route } from "./+types/abstracts.$abstractId.edit";
import { pageTitle } from "~/lib/site-meta";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { refuse, requireActor } from "~/lib/auth.server";
import {
  authorMayEdit,
  DeadlinePassedError,
  FieldErrors,
  finishesDraft,
  getDataAccess,
  ValidationError,
} from "~/lib/data-access";
import { ABSTRACT_LEVELS, ABSTRACT_STATUS_LABELS } from "~/lib/vocab";
import { formatDeadline, splitName } from "~/lib/format";
import { richTextWords } from "capsomer/behavior/rich-text-field";
import {
  AffiliationsFieldset,
  type InstitutionSuggestion,
  type AffiliationState,
  AuthorsFieldset,
  type AuthorState,
  emptyAuthor,
} from "~/components/abstract-authors";
import { AbstractReadOnlyPage, DecisionPanel } from "~/components/abstract-read-only";
import { AbstractPanel, PresentationPanel } from "~/components/abstract-form-panels";
import { readForm } from "@dustinedwards/site-runtime/body";
import { FORM_LIMIT } from "~/lib/form.server";
import { parseAbstractForm } from "~/lib/abstract-form.server";
import { FormErrors } from "~/components/form-errors";
import { errorFor, fieldErrorsOf } from "~/lib/field-errors";
import { confirmSubmit } from "capsomer/behavior/confirm-dialog";
import { tickOnlyAffiliation } from "~/lib/abstract-ticks";

export const handle = { hydrate: true };

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Edit Abstract"));
}

export async function loader({ request, context, params }: Route.LoaderArgs) {
  const { actor, user } = await requireActor(request);
  const { env } = context.get(cloudflareContext);
  const da = getDataAccess(env);

  let data;
  try {
    data = await da.abstracts.getForEdit(actor, params.abstractId);
  } catch (error) {
    refuse(error, request, "abstract");
  }

  const deadline = data.edition.submissionDeadline;
  // A withdrawn abstract is read-only for everyone.
  const editable =
    data.abstract.status !== "withdrawn" &&
    (data.asChair || authorMayEdit(data.edition, data.abstract.status));

  const canSeeDecision = data.asChair || data.abstract.submitterId === actor.userId;
  const [regions, categories, decision, slots] = await Promise.all([
    da.institutions.regionsOf(
      data.affiliations.filter((a) => a.region === null).map((a) => a.institution),
    ),
    da.abstractCategories.listForSubmission(data.abstract.editionId),
    canSeeDecision ? da.decisions.getForAbstract(actor, params.abstractId) : null,
    da.program.slotsFor([params.abstractId]),
  ]);

  return {
    abstract: {
      id: data.abstract.id,
      editionId: data.abstract.editionId,
      title: data.abstract.title,
      bodyText: data.abstract.bodyText ?? "",
      level: data.abstract.level ?? "",
      categoryId: data.abstract.categoryId ?? "",
      presentationPreference: data.abstract.presentationPreference,
      mentorName: data.abstract.mentorName ?? "",
      mentorEmail: data.abstract.mentorEmail ?? "",
      inCompetition: data.abstract.inCompetition,
      approvalsConfirmed: data.abstract.approvalsConfirmed,
      status: data.abstract.status,
    },
    edition: {
      name: data.edition.name,
      status: data.edition.status,
      submissionDeadline: deadline,
      wordLimit: data.wordLimit,
    },
    categories: categories.map((c) => ({ id: c.id, name: c.name })),
    authors: data.authors.map((a) => ({
      firstName: a.firstName,
      lastName: a.lastName,
      email: a.email ?? "",
      isPresenting: a.isPresenting,
      isCorresponding: a.isCorresponding,
      affiliationOrdinals: a.affiliationOrdinals,
    })),
    affiliations: data.affiliations.map((a) => ({
      institution: a.institution,
      department: a.department ?? "",
      city: a.city ?? "",
      region: a.region ?? regions.get(a.institution) ?? "",
      country: a.country ?? "",
    })),
    editable,
    decision,
    slot: slots.get(params.abstractId) ?? null,
    own: data.abstract.submitterId === actor.userId,
    // An organizer finishing a draft they started for its author.
    finishing: finishesDraft(actor, data.abstract) && data.abstract.submitterId !== actor.userId,
    // A first draft starts with its submitter as the first author, to correct.
    me:
      data.authors.length === 0 && data.abstract.submitterId === actor.userId
        ? { ...splitName(user.name), email: user.email }
        : null,
  };
}

export async function action({ request, context, params }: Route.ActionArgs) {
  const { actor } = await requireActor(request);
  const { env } = context.get(cloudflareContext);
  const da = getDataAccess(env);
  const form = await readForm(request, FORM_LIMIT);
  const intent = String(form.get("intent") ?? "save");

  try {
    const before = await da.abstracts.get(actor, params.abstractId);
    const own = before.submitterId === actor.userId;
    const finishing = !own && finishesDraft(actor, before);
    // The author goes back to My Abstracts, and a chair to the chairs' page of the abstract.
    const back = (done: "sent" | "saved" | "withdrawn") =>
      redirect(
        own
          ? `/my/abstracts?${done}=${before.id}`
          : finishing
            ? `/admin/editions/${before.editionId}/review/new?done=${done}`
            : `/admin/editions/${before.editionId}/review/${before.id}?done=${done}`,
      );

    if (intent === "withdraw") {
      await da.abstracts.withdraw(actor, params.abstractId);
      await notifyAbstract(env, params.abstractId, "withdrawn");
      return back("withdrawn");
    }

    const parsed = parseAbstractForm(form);
    if ("error" in parsed) return parsed;
    const { patch, affiliations, authors } = parsed;

    await da.abstracts.update(actor, params.abstractId, patch, { affiliations, authors });
    if (intent !== "submit") return { ok: "Saved." };

    // Its author sends a draft, or a revision; anything else is a change to an abstract already sent, saved above.
    const sends = finishing || (own && (before.status === "draft" || before.status === "revise"));
    const sent = sends && (await da.abstracts.submit(actor, params.abstractId)).sent;
    // The shared institution list grows only from an abstract that was submitted, never from a draft or a refused submit.
    for (const aff of sends || before.status !== "draft" ? affiliations : []) {
      const name = (aff.institution ?? "").trim();
      if (!name) continue;
      try {
        await da.institutions.ensure(actor, {
          name,
          city: aff.city,
          region: aff.region,
          country: aff.country,
        });
      } catch (error) {
        // A name the list refuses stays on the abstract as typed; it is not a reason to undo the submission.
        if (!(error instanceof ValidationError)) throw error;
      }
    }
    // The first send, and a revision sent back, are told to the author; saving a submitted abstract again is not.
    if (sent)
      await notifyAbstract(env, params.abstractId, finishing ? "submittedForYou" : "submitted");
    return back(sends && before.status === "draft" ? "sent" : "saved");
  } catch (error) {
    // Every field in error at once, for the summary; any other refusal is one message.
    if (error instanceof FieldErrors) return { fieldErrors: error.fields };
    if (error instanceof ValidationError || error instanceof DeadlinePassedError) {
      return { error: error.message };
    }
    refuse(error, request, "abstract");
  }
}

export default function EditAbstract({ loaderData }: Route.ComponentProps) {
  const { abstract, edition, categories, editable, decision, own, finishing } = loaderData;
  const actionData = useActionData<typeof action>();
  const status = useActionStatus(actionData);
  const errors = fieldErrorsOf(actionData);
  const navigation = useNavigation();
  const submitting = navigation.state === "submitting";

  const [authors, setAuthors] = useState<AuthorState[]>(() =>
    loaderData.authors.length > 0
      ? loaderData.authors
      : [
          loaderData.me
            ? { ...emptyAuthor(), ...loaderData.me, isPresenting: true, isCorresponding: true }
            : emptyAuthor(),
        ],
  );
  const [affiliations, setAffiliations] = useState<AffiliationState[]>(
    () => loaderData.affiliations,
  );
  const [bodyWords, setBodyWords] = useState(() => richTextWords(abstract.bodyText));
  const overLimit = bodyWords > edition.wordLimit;
  const [level, setLevel] = useState<string>(abstract.level);
  const levels = ABSTRACT_LEVELS;

  function updateAuthor(index: number, patch: Partial<AuthorState>) {
    setAuthors((prev) => prev.map((a, i) => (i === index ? { ...a, ...patch } : a)));
  }
  function toggleAffiliationForAuthor(index: number, ordinal: number) {
    setAuthors((prev) =>
      prev.map((a, i) => {
        if (i !== index) return a;
        const has = a.affiliationOrdinals.includes(ordinal);
        return {
          ...a,
          affiliationOrdinals: has
            ? a.affiliationOrdinals.filter((o) => o !== ordinal)
            : [...a.affiliationOrdinals, ordinal].sort((x, y) => x - y),
        };
      }),
    );
  }

  function updateAffiliation(index: number, patch: Partial<AffiliationState>) {
    setAffiliations((prev) => prev.map((a, i) => (i === index ? { ...a, ...patch } : a)));
  }
  function selectInstitution(index: number, suggestion: InstitutionSuggestion) {
    updateAffiliation(index, {
      institution: suggestion.name,
      city: suggestion.city ?? "",
      region: suggestion.region ?? "",
      country: suggestion.country ?? "",
    });
  }
  // The tick for an only affiliation is shown and sent without being stored (below); a second one added makes it a
  // choice, so it is stored then, and stays.
  function changeAffiliations(next: AffiliationState[]) {
    if (next.length > affiliations.length) {
      setAuthors((prev) => tickOnlyAffiliation(prev, affiliations.length));
    }
    setAffiliations(next);
  }
  // An affiliation moved or was removed: from[i] is the old index of the one now at i. Each author's
  // ordinals follow their affiliation, and one that was removed is dropped.
  function renumberAffiliations(from: number[]) {
    setAuthors((prev) =>
      prev.map((a) => ({
        ...a,
        affiliationOrdinals: a.affiliationOrdinals
          .map((o) => from.indexOf(o - 1) + 1)
          .filter((o) => o > 0)
          .sort((x, y) => x - y),
      })),
    );
  }

  const statusPill = (
    <Pill tone={abstract.status === "draft" ? "warn" : "ok"}>
      {ABSTRACT_STATUS_LABELS[abstract.status]}
    </Pill>
  );
  const back = own
    ? { label: "My Abstracts", href: "/my/abstracts" }
    : finishing
      ? { label: "Add Abstract", href: `/admin/editions/${abstract.editionId}/review/new` }
      : {
          label: "Reviews",
          href: `/admin/editions/${abstract.editionId}/review/${abstract.id}`,
        };
  const crumbs = [back, { label: "Abstract" }];

  if (!editable) {
    return (
      <AbstractReadOnlyPage
        abstract={abstract}
        edition={edition}
        categoryName={categories.find((c) => c.id === abstract.categoryId)?.name ?? null}
        decision={decision}
        abstractId={abstract.id}
        slot={loaderData.slot}
        authors={loaderData.authors}
        affiliations={loaderData.affiliations}
      />
    );
  }

  // Only its author submits an abstract or answers a decision, or an organizer who started it for them; a chair saves
  // changes to it.
  const isDraft = (own || finishing) && abstract.status === "draft";
  const isRevise = own && abstract.status === "revise";
  // Said again beside the disabled button: the count by the text box is far up the page.
  const tooLong = overLimit ? "over-limit" : undefined;
  const sentAuthors = tickOnlyAffiliation(authors, affiliations.length);

  return (
    <div className="member-page">
      <div className="member-head">
        <Breadcrumb items={crumbs} renderLink={routerRenderLink} />
        <Title as="h1" size={2}>
          {finishing
            ? "Add Abstract"
            : isDraft
              ? "Write Your Abstract"
              : own
                ? "Your Abstract"
                : "Edit Abstract"}
        </Title>
        <p className="member-facts">
          <span>{edition.name}</span>
          {statusPill}
        </p>
        {isRevise ? (
          <p className="member-deadline">
            The organizers asked for changes. You can resubmit until the program is set.
          </p>
        ) : edition.submissionDeadline ? (
          <p className="member-deadline">Deadline: {formatDeadline(edition.submissionDeadline)}</p>
        ) : null}
      </div>

      <DecisionPanel decision={decision} />

      <FormErrors errors={errors} post={actionData} />
      <FormStatus status={status} />

      <Stack as={Form} method="post" noValidate gap={6}>
        <AbstractPanel
          title={abstract.title}
          bodyText={abstract.bodyText}
          categoryId={abstract.categoryId}
          categories={categories}
          wordLimit={edition.wordLimit}
          bodyWords={bodyWords}
          onBodyChange={(value) => setBodyWords(richTextWords(value))}
          errors={errors}
          isDraft={isDraft}
        />

        <PresentationPanel
          level={level}
          levels={levels}
          onLevel={setLevel}
          preference={abstract.presentationPreference}
          mentorName={abstract.mentorName}
          mentorEmail={abstract.mentorEmail}
          inCompetition={abstract.inCompetition}
          approvalsConfirmed={abstract.approvalsConfirmed}
          errors={errors}
        />

        <AffiliationsFieldset
          affiliations={affiliations}
          onChange={changeAffiliations}
          updateAffiliation={updateAffiliation}
          selectInstitution={selectInstitution}
          renumber={renumberAffiliations}
          error={errorFor(errors, "affiliations")}
        />

        <AuthorsFieldset
          authors={sentAuthors}
          affiliations={affiliations}
          onChange={setAuthors}
          updateAuthor={updateAuthor}
          toggleAffiliationForAuthor={toggleAffiliationForAuthor}
          error={errorFor(errors, "authors")}
        />

        <input type="hidden" name="authors" value={JSON.stringify(sentAuthors)} />
        <input type="hidden" name="affiliations" value={JSON.stringify(affiliations)} />

        <div className="member-actions">
          {isDraft ? (
            <>
              <button
                type="submit"
                name="intent"
                value="submit"
                disabled={submitting || overLimit}
                aria-describedby={tooLong}
                className="cap-btn"
                data-variant="primary"
              >
                Submit Abstract
              </button>
              <button
                type="submit"
                name="intent"
                value="save"
                formNoValidate
                disabled={submitting}
                className="cap-btn"
              >
                Save Draft
              </button>
            </>
          ) : (
            <button
              type="submit"
              name="intent"
              value="submit"
              disabled={submitting || overLimit}
              aria-describedby={tooLong}
              className="cap-btn"
              data-variant="primary"
            >
              {isRevise ? "Resubmit Abstract" : "Save Changes"}
            </button>
          )}
          {tooLong ? (
            <p id={tooLong} className="member-over">
              {bodyWords - edition.wordLimit} over the {edition.wordLimit}-word limit.
            </p>
          ) : null}
          <Link to={back.href}>
            {own ? "Back to My Abstracts" : finishing ? "Finish Later" : "Back to Reviews"}
          </Link>
        </div>

        {/* A draft an organizer started is deleted from their list, not withdrawn. */}
        <div className="member-actions" hidden={finishing}>
          <button
            type="submit"
            name="intent"
            value="withdraw"
            formNoValidate
            disabled={submitting}
            onClick={(e) =>
              confirmSubmit(e, {
                title: isDraft ? "Withdraw this draft?" : "Withdraw this abstract?",
                lead: isDraft
                  ? "It stays on My Abstracts as Withdrawn and cannot be submitted. You cannot undo this."
                  : "It leaves the meeting, its reviewers, and the program. You cannot undo this.",
                action: isDraft ? "Withdraw Draft" : "Withdraw Abstract",
              })
            }
            className="cap-btn"
            data-variant="danger"
          >
            {isDraft ? "Withdraw Draft" : "Withdraw Abstract"}
          </button>
        </div>
      </Stack>
    </div>
  );
}
