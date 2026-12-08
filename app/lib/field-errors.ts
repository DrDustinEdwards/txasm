// A refused form, field by field. The server returns every field in error at once (data-access FieldErrors, as
// `fieldErrors` in the action's data) and the page marks each field and lists them in one summary. No server code here.

/** A field of a form and the words that say what is wrong with it; `id` is the field's id, so the summary can link to it. */
export type FieldError = { id: string; text: string };

/** The field errors an action returned, or none. */
export function fieldErrorsOf(data: unknown): FieldError[] {
  const list = (data as { fieldErrors?: unknown } | null | undefined)?.fieldErrors;
  return Array.isArray(list) ? (list as FieldError[]) : [];
}

/** The words for one field, or undefined: what a Capsomer field takes as its `error`. */
export function errorFor(errors: FieldError[], id: string): string | undefined {
  return errors.find((e) => e.id === id)?.text;
}
