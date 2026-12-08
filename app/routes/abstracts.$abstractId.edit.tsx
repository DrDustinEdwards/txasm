import { Stack } from "capsomer/react/stack";
import { Field, TextField } from "capsomer/react/field";
import { useState } from "react";
import { Banner } from "capsomer/react/banner";
import { Form, redirect, useActionData, useNavigation } from "react-router";
import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { Link } from "capsomer/react/link";
import type { Route } from "./+types/abstracts.$abstractId.edit";
import { pageTitle } from "~/lib/site-meta";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { refuse, requireActor } from "~/lib/auth.server";
import {
  type AffiliationInput,
  type AuthorInput,
  authorMayEdit,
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
  const { actor } = await requireActor(request);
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
    isChair(actor, data.abstract.editionId) ||
    (submissionWindow(data.edition) === "open" && authorMayEdit(data.abstract.status));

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
    return { ok: "Draft saved." };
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
    loaderData.authors.length > 0 ? loaderData.authors : [emptyAuthor()],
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

  if (!editable) {
    return (
      <div className="form-page cap-stack" data-gap="6">
        <h1 className="page-title">
          <RichText as="span" html={abstract.title} fallback="Untitled abstract" />
        </h1>
        <DecisionPanel decision={decision} />
        <Banner tone="warn">
          The submission deadline has passed. This abstract can no longer be edited.
        </Banner>
        <ReadOnlyAbstract
          bodyText={abstract.bodyText}
          authors={loaderData.authors}
          affiliations={loaderData.affiliations}
        />
        <Link to="/my/abstracts" className="strong">
          Back to my abstracts
        </Link>
      </div>
    );
  }

  return (
    <div className="form-page cap-stack" data-gap="6">
      <Stack gap={2}>
        <h1 className="page-title">Abstract</h1>
        <p className="small cap-muted">
          {edition.name} . Status: {ABSTRACT_STATUS_LABELS[abstract.status]}
          {edition.submissionDeadline
            ? ` . Deadline: ${formatDate(edition.submissionDeadline, DATE_TIME)}`
            : ""}
        </p>
      </Stack>

      <DecisionPanel decision={decision} />

      <FormStatus status={status} />

      <Stack as={Form} method="post" gap={6}>
        <RichTextField name="title" label="Title" tags={TITLE_TAGS} initialHTML={abstract.title} />

        <Stack gap={2}>
          <RichTextField
            name="bodyText"
            label="Abstract body"
            tags={BODY_TAGS}
            lines="multi"
            initialHTML={abstract.bodyText}
            describedBy="body-count"
            onValueChange={(value) => setBodyWords(richTextWords(value))}
          />
          <p
            id="body-count"
            aria-live="polite"
            className={overLimit ? "small strong crit-text" : "small cap-muted"}
          >
            {bodyWords} / {edition.wordLimit} words
            {overLimit
              ? ". Over the limit. Trim the body to submit; you can still save a draft."
              : ""}
          </p>
        </Stack>

        <div className="cap-grid" data-cols="2">
          <Stack gap={2}>
            <label htmlFor="level" className="cap-field-label">
              Level
            </label>
            <select
              id="level"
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
          </Stack>

          <Field label="Topic" id="categoryId">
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

        <Field label="Presentation preference" id="presentationPreference">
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

        <div className="cap-grid" data-cols="2">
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

        <Stack gap={2}>
          <label className="cap-check">
            <input
              type="checkbox"
              name="inCompetition"
              defaultChecked={abstract.inCompetition}
              disabled={!isStudentLevel(level)}
              aria-describedby="competition-help"
            />
            Enter this presentation in the student award competition
          </label>
          <p id="competition-help" className="small cap-muted">
            For undergraduate and graduate students. Judges score your presentation at the meeting.
          </p>
        </Stack>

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

        <div className="cap-cluster">
          <button
            type="submit"
            name="intent"
            value="save"
            disabled={submitting}
            className="cap-btn"
          >
            Save draft
          </button>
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
            value="withdraw"
            disabled={submitting}
            onClick={(e) =>
              confirmSubmit(e, { title: "Withdraw this abstract?", action: "Withdraw abstract" })
            }
            className="small strong crit-text"
          >
            Withdraw
          </button>
          <Link to="/my/abstracts" className="small strong cap-muted">
            Back
          </Link>
        </div>
      </Stack>
    </div>
  );
}
