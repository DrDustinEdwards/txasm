import { FieldErrors } from "./data-access";

/**
 * The fields an admin form cannot be saved without, checked before the data layer is asked: every blank one comes back
 * at once as a field error, so the page marks each field and lists them in its summary. `fields` maps a form field's
 * name to the words for it ("name" to "a name"); `suffix` is what the page adds to the field's id (a row's id, `-new`).
 */
export function requireFields(form: FormData, fields: Record<string, string>, suffix = ""): void {
  const missing = Object.entries(fields)
    .filter(([name]) => String(form.get(name) ?? "").trim() === "")
    .map(([name, words]) => ({ id: `${name}${suffix}`, text: `Enter ${words}.` }));
  if (missing.length > 0) throw new FieldErrors(missing);
}
