import { Check, Field, TextField } from "capsomer/react/field";
import { Panel } from "capsomer/react/panel";
import { RichTextField } from "capsomer/react/rich-text-field";
import { BODY_TAGS } from "~/lib/richtext";
import {
  ABSTRACT_LEVEL_LABELS,
  type AbstractLevel,
  isStudentLevel,
  PRESENTATION_PREFERENCE_LABELS,
  PRESENTATION_PREFERENCES,
  type PresentationPreference,
} from "~/lib/vocab";
import "capsomer/toolbar.css";
import "capsomer/rich-text-field.css";
import "~/styles/member.css";
import { errorFor, type FieldError } from "~/lib/field-errors";
import { NativeSelect } from "capsomer/react/select-native";

// The abstract form's first two panels: the text, then the presentation. The form's state lives in the route.
export function AbstractPanel({
  title,
  bodyText,
  categoryId,
  categories,
  wordLimit,
  bodyWords,
  onBodyChange,
  errors,
  isDraft,
}: {
  isDraft: boolean;
  title: string;
  bodyText: string;
  categoryId: string;
  categories: Array<{ id: string; name: string }>;
  wordLimit: number;
  bodyWords: number;
  onBodyChange: (value: string) => void;
  errors: FieldError[];
}) {
  const over = bodyWords - wordLimit;
  return (
    <Panel title="The Abstract" id="panel-abstract">
      <div className="member-fields">
        <div id="title">
          <RichTextField
            name="title"
            label="Title"
            tags={BODY_TAGS}
            initialHTML={title}
            error={errorFor(errors, "title")}
            required
          />
        </div>
        <div className="member-fields" id="bodyText">
          <RichTextField
            name="bodyText"
            label="Abstract text"
            tags={BODY_TAGS}
            lines="multi"
            initialHTML={bodyText}
            describedBy="body-count"
            error={errorFor(errors, "bodyText")}
            required
            onValueChange={onBodyChange}
          />
          {/* The count is read on request (it describes the field); only crossing the limit is announced, in a region
              that is always in the page, with words that do not change as the count does. */}
          <p role="status" className="cap-sr-only">
            {over > 0 ? "Over the word limit." : ""}
          </p>
          <p id="body-count" className={over > 0 ? "member-over" : "member-help"}>
            {bodyWords} of {wordLimit} words
            {over > 0
              ? `. ${over} over the limit. ${isDraft ? "Trim the text to submit; you can still save a draft." : "Trim the text to save."}`
              : ""}
          </p>
        </div>
        <Field label="Topic" id="categoryId" error={errorFor(errors, "categoryId")} required>
          <NativeSelect
            name="categoryId"
            defaultValue={categoryId}
            options={[
              { value: "", label: "Choose a topic" },
              ...categories.map((category) => ({ value: category.id, label: category.name })),
            ]}
          />
        </Field>
      </div>
    </Panel>
  );
}

export function PresentationPanel({
  level,
  levels,
  onLevel,
  preference,
  mentorName,
  mentorEmail,
  inCompetition,
  approvalsConfirmed,
  errors,
}: {
  level: string;
  levels: readonly AbstractLevel[];
  onLevel: (level: string) => void;
  preference: PresentationPreference;
  mentorName: string;
  mentorEmail: string;
  inCompetition: boolean;
  approvalsConfirmed: boolean;
  errors: FieldError[];
}) {
  const student = isStudentLevel(level);
  return (
    <Panel title="The Presentation" id="panel-presentation">
      <div className="member-fields">
        <div className="member-pair">
          <Field label="Your level" id="level" error={errorFor(errors, "level")} required>
            <NativeSelect
              name="level"
              value={level}
              onChange={(e) => onLevel(e.target.value)}
              options={[
                { value: "", label: "Choose a level" },
                ...levels.map((option) => ({
                  value: option,
                  label: ABSTRACT_LEVEL_LABELS[option],
                })),
              ]}
            />
          </Field>
          <Field label="Oral or poster" id="presentationPreference">
            <NativeSelect
              name="presentationPreference"
              defaultValue={preference}
              options={PRESENTATION_PREFERENCES.map((pref) => ({
                value: pref,
                label: PRESENTATION_PREFERENCE_LABELS[pref],
              }))}
            />
          </Field>
        </div>

        <div className="member-fields">
          <Check
            name="approvalsConfirmed"
            required
            defaultChecked={approvalsConfirmed}
            aria-invalid={errorFor(errors, "approvalsConfirmed") ? true : undefined}
            aria-describedby={
              errorFor(errors, "approvalsConfirmed") ? "approvals-error" : undefined
            }
            label={
              // One element, so the marker follows the words instead of taking a column of its own.
              <span>
                Any approval this work needs was obtained (IRB for human subjects, IACUC for
                animals, and IBC for biosafety and recombinant DNA), or none is needed{" "}
                <span className="cap-field-required" aria-hidden="true">
                  Required
                </span>
              </span>
            }
          />
          <p
            id="approvals-error"
            className="cap-field-error"
            hidden={!errorFor(errors, "approvalsConfirmed")}
          >
            {errorFor(errors, "approvalsConfirmed")}
          </p>
        </div>

        {/* Hidden, not removed, when the level is not a student's: the mentor fields keep their values. */}
        <div className="member-fields" hidden={!student}>
          <div className="member-pair">
            <TextField
              id="mentorName"
              name="mentorName"
              label="Faculty mentor name (optional)"
              defaultValue={mentorName}
            />
            <TextField
              id="mentorEmail"
              name="mentorEmail"
              type="email"
              label="Faculty mentor email (optional)"
              error={errorFor(errors, "mentorEmail")}
              defaultValue={mentorEmail}
            />
          </div>
          <div className="member-fields">
            <Check
              name="inCompetition"
              defaultChecked={inCompetition}
              disabled={!student}
              aria-invalid={errorFor(errors, "inCompetition") ? true : undefined}
              aria-describedby={errorFor(errors, "inCompetition") ? "competition-error" : undefined}
              label="Enter this presentation in the student award competition (undergraduate and graduate students)"
            />
            <p className="member-help">
              Judging needs a single presenter: mark exactly one author as presenting.
            </p>
            <p
              id="competition-error"
              className="cap-field-error"
              hidden={!errorFor(errors, "inCompetition")}
            >
              {errorFor(errors, "inCompetition")}
            </p>
          </div>
        </div>
      </div>
    </Panel>
  );
}
