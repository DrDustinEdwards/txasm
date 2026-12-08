import "capsomer/plan-choice.css";
import type { ReactNode } from "react";
import { Check } from "capsomer/react/field";

type Option = {
  value: string;
  name: ReactNode;
  price?: ReactNode;
  note?: ReactNode;
  disabled?: boolean;
};

/**
 * Capsomer's PlanChoice with the error of a refused post tied to it: the group and each choice are marked invalid and
 * described by the message, which sits under the choices. `id` is what the error summary links to.
 */
export function TypeChoice({
  id,
  name,
  legend,
  options,
  defaultValue,
  error,
  className,
}: {
  id: string;
  name: string;
  legend: ReactNode;
  options: Option[];
  defaultValue?: string;
  error?: string;
  className?: string;
}) {
  const errorId = `${id}-error`;
  return (
    <fieldset
      id={id}
      tabIndex={-1}
      className={className ? `cap-plan-choice ${className}` : "cap-plan-choice"}
      aria-describedby={error ? errorId : undefined}
      data-invalid={error ? "true" : undefined}
    >
      <legend>{legend}</legend>
      <div className="cap-plan-choice-options">
        {options.map((o) => (
          <Check
            key={o.value}
            type="radio"
            variant="card"
            name={name}
            value={o.value}
            disabled={o.disabled}
            required
            aria-invalid={error ? true : undefined}
            defaultChecked={defaultValue === o.value}
            label={
              <span className="cap-plan-option-text">
                <span className="cap-plan-option-name">{o.name}</span>
                {o.price ? <span className="cap-plan-option-price">{o.price}</span> : null}
                {o.note ? <span className="cap-plan-option-note">{o.note}</span> : null}
              </span>
            }
          />
        ))}
      </div>
      <p className="cap-field-error" id={errorId} hidden={!error}>
        {error}
      </p>
    </fieldset>
  );
}
