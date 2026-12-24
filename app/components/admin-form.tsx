import type { ReactNode } from "react";
import { Form, type FetcherWithComponents } from "react-router";
import { FormErrors } from "~/components/form-errors";
import { FormActions } from "~/components/form-layout";
import { useSending } from "~/components/intent-form";
import type { FieldError } from "~/lib/field-errors";

/**
 * A posted admin form in the one layout: the summary of its errors at the top (each a link to its field), its sections
 * in a single column, then the bar with the one primary button and a plain Cancel. It names its action in a hidden
 * `intent`, as IntentForm does, and posts through a fetcher when it is given one.
 */
export function AdminForm({
  intent,
  fields = {},
  submit,
  busy,
  cancelTo,
  onCancel,
  sticky = false,
  quiet = false,
  errors = [],
  scope,
  post,
  fetcher,
  action,
  disabled,
  encType,
  children,
  barNote,
  keepScroll,
}: {
  intent: string;
  fields?: Record<string, string>;
  submit: string;
  busy?: string;
  cancelTo?: string;
  onCancel?: () => void;
  sticky?: boolean;
  /** Not the page's primary action: a plain button, not the navy one. */
  quiet?: boolean;
  errors?: FieldError[];
  /** The end of the ids of this form's fields (a row's `-id`), where several forms share a page: only theirs are listed. */
  scope?: string;
  post?: unknown;
  fetcher?: FetcherWithComponents<unknown>;
  action?: string;
  disabled?: boolean;
  encType?: "multipart/form-data";
  children: ReactNode;
  barNote?: ReactNode;
  /** A save leaves the page where it is scrolled, for a form opened far down a long list. */
  keepScroll?: boolean;
}) {
  const sending = useSending(intent, fields, fetcher);
  const FormComponent = fetcher ? fetcher.Form : Form;
  return (
    <FormComponent
      method="post"
      action={action}
      encType={encType}
      noValidate
      preventScrollReset={keepScroll}
      className="form-column"
    >
      <input type="hidden" name="intent" value={intent} />
      {Object.entries(fields).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      <FormErrors
        errors={scope ? errors.filter((e) => e.id.endsWith(scope)) : errors}
        post={post}
      />
      {children}
      <FormActions
        submit={submit}
        busy={busy}
        sending={sending}
        disabled={disabled}
        cancelTo={cancelTo}
        onCancel={onCancel}
        sticky={sticky}
        quiet={quiet}
      >
        {barNote}
      </FormActions>
    </FormComponent>
  );
}
