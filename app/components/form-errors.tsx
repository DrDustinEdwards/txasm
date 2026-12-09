import "capsomer/error-summary.css";
import { useState } from "react";
import { ErrorSummary } from "capsomer/react/error-summary";
import type { FieldError } from "~/lib/field-errors";

/**
 * The summary at the top of a refused form: every field in error, each a link to its field. Focus moves to it after each
 * failed post, even when the same fields fail again (it is made new for each post, `post` being the action's data).
 */
export function FormErrors({ errors, post }: { errors: FieldError[]; post: unknown }) {
  const [seen, setSeen] = useState({ post, count: 0 });
  if (seen.post !== post) setSeen({ post, count: seen.count + 1 });
  if (errors.length === 0) return null;
  return <ErrorSummary key={seen.count} errors={errors} />;
}

/** The error line under a control that is not a Capsomer field (a check, a quantity), kept in the page so the control's
 * aria-describedby always points at something. Its id is `${id}-error`. */
export function FieldError({ id, error }: { id: string; error: string | undefined }) {
  return (
    <p className="cap-field-error" id={`${id}-error`} hidden={!error}>
      {error}
    </p>
  );
}

/** The aria props that tie a control to its FieldError. */
export function errorProps(id: string, error: string | undefined) {
  return error ? { "aria-invalid": true as const, "aria-describedby": `${id}-error` } : {};
}
