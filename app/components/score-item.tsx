import { Text } from "capsomer/react/text";
import { FieldError } from "~/components/form-errors";
import { RUBRICS, scoresOf } from "~/lib/rubrics";
import type { AbstractFormat } from "~/lib/vocab";

/**
 * One rubric item of a judge's score sheet. Where each score is described (the poster rubric) every score is a row with
 * its words, so the judge reads them while choosing; otherwise the scores are a row of buttons.
 */
export function ScoreItem({
  rubric,
  item,
  number,
  value,
  disabled,
  error,
}: {
  rubric: AbstractFormat;
  item: { id: string; label: string; description: string | null; levels: string[] | null };
  number: number;
  value: number | undefined;
  disabled: boolean;
  error: string | undefined;
}) {
  const { scoreWords } = RUBRICS[rubric];
  const scores = scoresOf(rubric);
  // A scale edited since the descriptions were written would misname scores, so they show only when they cover it.
  const levels = item.levels?.length === scores.length ? item.levels : null;
  const radio = (score: number) => (
    <input type="radio" name={`score-${item.id}`} value={score} defaultChecked={value === score} />
  );
  return (
    <fieldset
      id={`score-${item.id}`}
      tabIndex={-1}
      className={levels ? "score-levels" : "cap-seg"}
      disabled={disabled}
      aria-invalid={error ? true : undefined}
      aria-describedby={
        [item.description && `about-${item.id}`, error && `score-${item.id}-error`]
          .filter(Boolean)
          .join(" ") || undefined
      }
    >
      <legend>
        {number}. {item.label}
      </legend>
      {item.description ? (
        <Text id={`about-${item.id}`} size="small" tone="muted">
          {item.description}
        </Text>
      ) : null}
      {levels ? (
        scores.map((score, at) => (
          <label key={score}>
            {radio(score)}
            <span>
              <strong>
                {score} {scoreWords[score]}
              </strong>
              <span>{levels[at]}</span>
            </span>
          </label>
        ))
      ) : (
        <div className="cap-seg-options" data-size="lg" data-fill="">
          {scores.map((score) => (
            <label key={score}>
              {radio(score)} {score}
              {scoreWords[score] ? (
                <span className="cap-sr-only">, {scoreWords[score]}</span>
              ) : null}
            </label>
          ))}
        </div>
      )}
      <FieldError id={`score-${item.id}`} error={error} />
    </fieldset>
  );
}
