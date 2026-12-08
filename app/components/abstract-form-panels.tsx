import { Field, TextField } from "capsomer/react/field";
import { Panel } from "capsomer/react/panel";
import { RichTextField } from "capsomer/react/rich-text-field";
import { BODY_TAGS, TITLE_TAGS } from "~/lib/richtext";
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

// The toolbar formats the text that is selected; choosing a format with nothing selected and then typing does nothing.
const FORMAT_HELP = "Select the text first, then choose italic, superscript or subscript.";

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
}: {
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
    <Panel title="1. The abstract" id="panel-abstract">
      <div className="member-fields">
        <div id="title">
          <RichTextField
            name="title"
            label="Title"
            tags={TITLE_TAGS}
            initialHTML={title}
            help={FORMAT_HELP}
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
            describedBy="body-count body-format"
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
              ? `. ${over} over the limit. Trim the text to submit; you can still save a draft.`
              : ""}
          </p>
          <p id="body-format" className="member-help">
            {FORMAT_HELP} The Enter key does not start a new line.
          </p>
        </div>
        <Field label="Topic" id="categoryId" error={errorFor(errors, "categoryId")} required>
          <select name="categoryId" defaultValue={categoryId} className="cap-select">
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
  errors,
}: {
  level: string;
  levels: readonly AbstractLevel[];
  onLevel: (level: string) => void;
  preference: PresentationPreference;
  mentorName: string;
  mentorEmail: string;
  inCompetition: boolean;
  errors: FieldError[];
}) {
  const student = isStudentLevel(level);
  return (
    <Panel title="2. The presentation" id="panel-presentation">
      <div className="member-fields">
        <div className="member-pair">
          <Field label="Your level" id="level" error={errorFor(errors, "level")} required>
            <select
              name="level"
              value={level}
              onChange={(e) => onLevel(e.target.value)}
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
            <select name="presentationPreference" defaultValue={preference} className="cap-select">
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
              defaultValue={mentorName}
              help="Optional."
            />
            <TextField
              id="mentorEmail"
              name="mentorEmail"
              type="email"
              label="Faculty mentor email"
              error={errorFor(errors, "mentorEmail")}
              defaultValue={mentorEmail}
              help="Optional. Your mentor will not judge your presentation."
            />
          </div>
          <div className="member-fields">
            <label className="cap-check">
              <input
                type="checkbox"
                name="inCompetition"
                defaultChecked={inCompetition}
                disabled={!student}
                aria-invalid={errorFor(errors, "inCompetition") ? true : undefined}
                aria-describedby={
                  errorFor(errors, "inCompetition")
                    ? "competition-error competition-help"
                    : "competition-help"
                }
              />
              Enter this presentation in the student award competition
            </label>
            <p
              id="competition-error"
              className="cap-field-error"
              hidden={!errorFor(errors, "inCompetition")}
            >
              {errorFor(errors, "inCompetition")}
            </p>
            <p id="competition-help" className="member-help">
              For undergraduate and graduate students. Judges score your presentation at the
              meeting.
            </p>
          </div>
        </div>
      </div>
    </Panel>
  );
}
