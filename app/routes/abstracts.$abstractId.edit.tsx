import { Stack } from "capsomer/react/stack";
import { Title } from "capsomer/react/text";
import { Field, TextField } from "capsomer/react/field";
import { useState } from "react";
import { Banner } from "capsomer/react/banner";
import { Form, redirect, useActionData, useNavigation } from "react-router";
import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { Link, ButtonLink, routerRenderLink } from "capsomer/react/link";
import { Breadcrumb } from "capsomer/react/breadcrumb";
import { Panel } from "capsomer/react/panel";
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
  type AffiliationInput,
  type AuthorInput,
  DeadlinePassedError,
  getDataAccess,
  isChair,
  submissionWindow,
  ValidationError,
} from "~/lib/data-access";
import {
  ABSTRACT_LEVEL_LABELS,
  ABSTRACT_LEVELS,
  ABSTRACT_STATUS_LABELS,
  type AbstractLevel,
  isStudentLevel,
  PRESENTATION_PREFERENCE_LABELS,
  PRESENTATION_PREFERENCES,
  type PresentationPreference,
  SUBMISSION_LEVELS,
} from "~/lib/vocab";
import { DATE_TIME } from "~/lib/format";
import { formatDate } from "capsomer/behavior/time";
import { richTextWords } from "capsomer/behavior/rich-text-field";
import { RichTextField } from "capsomer/react/rich-text-field";
import { BODY_TAGS, TITLE_TAGS } from "~/lib/richtext";
import {
  AffiliationsFieldset,
  type InstitutionSuggestion,
  type AffiliationState,
  AuthorsFieldset,
  type AuthorState,
  emptyAuthor,
} from "~/components/abstract-authors";
import { DecisionPanel, ReadOnlyAbstract } from "~/components/abstract-read-only";
import { readForm } from "@dustinedwards/site-runtime/body";
import { FORM_LIMIT } from "~/lib/form.server";
import { confirmSubmit } from "capsomer/behavior/confirm-dialog";
import { RichText } from "capsomer/react/trusted-html";
import "capsomer/toolbar.css";
import "capsomer/rich-text-field.css";

export const handle = { hydrate: true };

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Edit abstract"));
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

  const regions = await da.institutions.regionsOf(data.affiliations.map((a) => a.institution));
  const categories = await da.abstractCategories.listForSubmission(data.abstract.editionId);
  const deadline = data.edition.submissionDeadline;
  const editable =
    isChair(actor, data.abstract.editionId) || submissionWindow(data.edition) === "open";

  const canSeeDecision =
    isChair(actor, data.abstract.editionId) || data.abstract.submitterId === actor.userId;
  const decision = canSeeDecision
    ? await da.decisions.getForAbstract(actor, params.abstractId)
    : null;

  return {
    abstract: {
      id: data.abstract.id,
      title: data.abstract.title,
      bodyText: data.abstract.bodyText ?? "",
      level: data.abstract.level ?? "",
      categoryId: data.abstract.categoryId ?? "",
      presentationPreference: data.abstract.presentationPreference,
      mentorName: data.abstract.mentorName ?? "",
      mentorEmail: data.abstract.mentorEmail ?? "",
      inCompetition: data.abstract.inCompetition,
      status: data.abstract.status,
    },
    edition: {
      name: data.edition.name,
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
      region: regions.get(a.institution) ?? "",
      country: a.country ?? "",
    })),
    editable,
    decision,
    // A first draft starts with its submitter as the first author, to correct.
    me:
      data.authors.length === 0 && data.abstract.submitterId === actor.userId
        ? {
            firstName:
              (user.name ?? "").trim().split(/\s+/).slice(0, -1).join(" ") ||
              (user.name ?? "").trim(),
            lastName:
              (user.name ?? "").trim().split(/\s+/).length > 1
                ? (user.name ?? "").trim().split(/\s+/).pop()!
                : "",
            email: user.email,
          }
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
    if (intent === "withdraw") {
      await da.abstracts.withdraw(actor, params.abstractId);
      return redirect("/my/abstracts");
    }

    let authors: unknown;
    let affiliations: unknown;
    try {
      authors = JSON.parse(String(form.get("authors") ?? "[]"));
      affiliations = JSON.parse(String(form.get("affiliations") ?? "[]"));
    } catch {
      return { error: "Could not read the authors or affiliations. Try again." };
    }
    if (!Array.isArray(authors) || !Array.isArray(affiliations)) {
      return { error: "Could not read the authors or affiliations. Try again." };
    }

    const prefRaw = String(form.get("presentationPreference") ?? "either");
    const presentationPreference: PresentationPreference = (
      PRESENTATION_PREFERENCES as readonly string[]
    ).includes(prefRaw)
      ? (prefRaw as PresentationPreference)
      : "either";

    const levelRaw = String(form.get("level") ?? "");
    const level = (ABSTRACT_LEVELS as readonly string[]).includes(levelRaw)
      ? (levelRaw as AbstractLevel)
      : null;

    await da.abstracts.update(actor, params.abstractId, {
      title: String(form.get("title") ?? ""),
      bodyText: String(form.get("bodyText") ?? ""),
      level,
      categoryId: String(form.get("categoryId") ?? ""),
      presentationPreference,
      mentorName: String(form.get("mentorName") ?? ""),
      mentorEmail: String(form.get("mentorEmail") ?? ""),
      inCompetition: form.get("inCompetition") === "on",
    });
    await da.abstracts.setContributors(actor, params.abstractId, {
      affiliations: affiliations as AffiliationInput[],
      authors: authors as AuthorInput[],
    });

    if (intent === "submit") {
      const affRows = affiliations as Array<{
        institution?: string;
        city?: string;
        region?: string;
        country?: string;
      }>;
      for (const aff of affRows) {
        const name = (aff.institution ?? "").trim();
        if (name) {
          await da.institutions.ensure(actor, {
            name,
            city: aff.city,
            region: aff.region,
            country: aff.country,
          });
        }
      }
      await da.abstracts.submit(actor, params.abstractId);
      return redirect("/my/abstracts");
    }
    return { ok: "Saved. You can leave and come back to it." };
  } catch (error) {
    if (error instanceof ValidationError || error instanceof DeadlinePassedError) {
      return { error: error.message };
    }
    refuse(error, request, "abstract");
  }
}

export default function EditAbstract({ loaderData }: Route.ComponentProps) {
  const { abstract, edition, categories, editable, decision } = loaderData;
  const actionData = useActionData<typeof action>();
  const status = useActionStatus(actionData);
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
  // An old abstract keeps a level the form no longer offers.
  const levels = ABSTRACT_LEVELS.filter(
    (l) => (SUBMISSION_LEVELS as readonly string[]).includes(l) || l === abstract.level,
  );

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
      country: suggestion.country ?? "USA",
    });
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
  const crumbs = [{ label: "My abstracts", href: "/my/abstracts" }, { label: "Abstract" }];

  if (!editable) {
    return (
      <div className="member-page">
        <div className="member-head">
          <Breadcrumb items={crumbs} renderLink={routerRenderLink} />
          <Title as="h1" size={2}>
            <RichText as="span" html={abstract.title} fallback="Untitled abstract" />
          </Title>
          <p className="member-facts">
            <span>{edition.name}</span>
            {statusPill}
          </p>
        </div>
        <DecisionPanel decision={decision} />
        <Banner tone="warn">
          The submission deadline has passed. This abstract can no longer be edited.
        </Banner>
        <ReadOnlyAbstract
          bodyText={abstract.bodyText}
          authors={loaderData.authors}
          affiliations={loaderData.affiliations}
        />
        <div>
          <ButtonLink to="/my/abstracts" variant="secondary">
            Back to my abstracts
          </ButtonLink>
        </div>
      </div>
    );
  }

  const isDraft = abstract.status === "draft";
  const student = isStudentLevel(level);

  return (
    <div className="member-page">
      <div className="member-head">
        <Breadcrumb items={crumbs} renderLink={routerRenderLink} />
        <Title as="h1" size={2}>
          {isDraft ? "Write your abstract" : "Your abstract"}
        </Title>
        <p className="member-facts">
          <span>{edition.name}</span>
          {statusPill}
          {edition.submissionDeadline ? (
            <span>Deadline {formatDate(edition.submissionDeadline, DATE_TIME)}</span>
          ) : null}
        </p>
      </div>

      <DecisionPanel decision={decision} />

      <FormStatus status={status} />

      <Stack as={Form} method="post" gap={6}>
        <Panel title="1. The abstract">
          <div className="member-fields">
            <RichTextField
              name="title"
              label="Title"
              tags={TITLE_TAGS}
              initialHTML={abstract.title}
              required
            />

            <div className="member-fields">
              <RichTextField
                name="bodyText"
                label="Abstract text"
                tags={BODY_TAGS}
                lines="multi"
                initialHTML={abstract.bodyText}
                describedBy="body-count"
                required
                onValueChange={(value) => setBodyWords(richTextWords(value))}
              />
              <p
                id="body-count"
                aria-live="polite"
                className={overLimit ? "member-over" : "member-help"}
              >
                {bodyWords} of {edition.wordLimit} words
                {overLimit
                  ? `. ${bodyWords - edition.wordLimit} over the limit. Trim the text to submit; you can still save a draft.`
                  : ""}
              </p>
            </div>

            <Field label="Topic" id="categoryId" required>
              <select name="categoryId" defaultValue={abstract.categoryId} className="cap-select">
                <option value="">Choose a topic</option>
                {categories.map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.name}
                  </option>
                ))}
              </select>
            </Field>
          </div>
        </Panel>

        <Panel title="2. The presentation">
          <div className="member-fields">
            <div className="member-pair">
              <Field label="Your level" id="level" required>
                <select
                  name="level"
                  value={level}
                  onChange={(e) => setLevel(e.target.value)}
                  className="cap-select"
                >
                  <option value="">Choose a level</option>
                  {levels.map((option) => (
                    <option key={option} value={option}>
                      {ABSTRACT_LEVEL_LABELS[option]}
                    </option>
                  ))}
                </select>
              </Field>

              <Field label="Oral or poster" id="presentationPreference">
                <select
                  name="presentationPreference"
                  defaultValue={abstract.presentationPreference}
                  className="cap-select"
                >
                  {PRESENTATION_PREFERENCES.map((pref) => (
                    <option key={pref} value={pref}>
                      {PRESENTATION_PREFERENCE_LABELS[pref]}
                    </option>
                  ))}
                </select>
              </Field>
            </div>

            {/* Hidden, not removed, when the level is not a student's: the mentor fields keep their values. */}
            <div className="member-fields" hidden={!student}>
              <div className="member-pair">
                <TextField
                  id="mentorName"
                  name="mentorName"
                  label="Faculty mentor name"
                  defaultValue={abstract.mentorName}
                  help="Optional."
                />
                <TextField
                  id="mentorEmail"
                  name="mentorEmail"
                  type="email"
                  label="Faculty mentor email"
                  defaultValue={abstract.mentorEmail}
                  help="Optional. Your mentor will not judge your presentation."
                />
              </div>
              <div className="member-fields">
                <label className="cap-check">
                  <input
                    type="checkbox"
                    name="inCompetition"
                    defaultChecked={abstract.inCompetition}
                    disabled={!student}
                    aria-describedby="competition-help"
                  />
                  Enter this presentation in the student award competition
                </label>
                <p id="competition-help" className="member-help">
                  For undergraduate and graduate students. Judges score your presentation at the
                  meeting.
                </p>
              </div>
            </div>
          </div>
        </Panel>

        <AffiliationsFieldset
          affiliations={affiliations}
          onChange={setAffiliations}
          updateAffiliation={updateAffiliation}
          selectInstitution={selectInstitution}
          renumber={renumberAffiliations}
        />

        <AuthorsFieldset
          authors={authors}
          affiliations={affiliations}
          onChange={setAuthors}
          updateAuthor={updateAuthor}
          toggleAffiliationForAuthor={toggleAffiliationForAuthor}
        />

        <input type="hidden" name="authors" value={JSON.stringify(authors)} />
        <input type="hidden" name="affiliations" value={JSON.stringify(affiliations)} />

        <div className="member-actions member-sticky">
          {isDraft ? (
            <>
              <button
                type="submit"
                name="intent"
                value="submit"
                disabled={submitting || overLimit}
                className="cap-btn"
                data-variant="primary"
              >
                Submit abstract
              </button>
              <button
                type="submit"
                name="intent"
                value="save"
                disabled={submitting}
                className="cap-btn"
              >
                Save draft
              </button>
            </>
          ) : (
            <button
              type="submit"
              name="intent"
              value="submit"
              disabled={submitting || overLimit}
              className="cap-btn"
              data-variant="primary"
            >
              Save changes
            </button>
          )}
          <Link to="/my/abstracts">Back to my abstracts</Link>
        </div>

        <div className="cap-danger" role="group" aria-labelledby="withdraw-h">
          <p className="cap-danger-title" id="withdraw-h">
            Withdraw this abstract
          </p>
          <div className="cap-danger-actions">
            <button
              type="submit"
              name="intent"
              value="withdraw"
              disabled={submitting}
              onClick={(e) =>
                confirmSubmit(e, { title: "Withdraw this abstract?", action: "Withdraw abstract" })
              }
              className="cap-btn"
              data-variant="danger"
            >
              Withdraw abstract
            </button>
            <span className="cap-danger-note">
              It leaves the meeting and the reviewers. You cannot undo this.
            </span>
          </div>
        </div>
      </Stack>
    </div>
  );
}
