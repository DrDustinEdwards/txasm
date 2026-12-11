import { useEffect, useRef, useState, type ReactNode } from "react";
import { Form, useNavigation } from "react-router";
import { FormActions, FormSection } from "~/components/form-layout";
import { useSending } from "~/components/intent-form";
import "~/styles/admin-forms.css";

/**
 * The second step of an action on many rows at once, answered by the server so it works with no script: what the
 * action will do, how many rows it reaches (each named), whether anyone is emailed, then one button that does it and a
 * Cancel that does nothing. The rows and the choice go back as hidden fields with the server's `token`, which the
 * server checks against the rows, so the confirmation cannot be used on rows other than those shown here.
 */
export function BulkConfirm({
  intent,
  title,
  lead,
  rows,
  rowNoun,
  fields,
  token,
  rowField,
  submit,
  busy,
  cancelTo,
  children,
}: {
  intent: string;
  title: string;
  /** What will happen, in one or two sentences. */
  lead: ReactNode;
  /** The rows the action reaches, by name. */
  rows: readonly { id: string; name: string }[];
  /** The singular noun for the list's name: "abstract". */
  rowNoun: string;
  /** The hidden fields besides the rows (the choice made for them). */
  fields: Record<string, string>;
  token: string;
  /** The name the row ids are posted under. */
  rowField: string;
  submit: string;
  busy: string;
  cancelTo: string;
  children?: ReactNode;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const [dismissed, setDismissed] = useState<string | null>(null);
  // A new post is a new answer: a step that was cancelled shows again if the same rows are asked about again.
  const posting = useNavigation().state === "submitting";
  if (posting && dismissed !== null) setDismissed(null);
  const sending = useSending(intent, fields);
  // The answer replaces what was on screen, so the person is moved to it.
  useEffect(() => heading.current?.focus(), []);
  // Cancel closes the step on the page; with no script it is a link that loads the list again.
  if (dismissed === token) return null;
  return (
    <Form
      method="post"
      noValidate
      className="add-panel"
      aria-labelledby="bulk-confirm-title"
      id="bulk-confirm"
    >
      <input type="hidden" name="intent" value={intent} />
      <input type="hidden" name="confirmToken" value={token} />
      {Object.entries(fields).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      {rows.map((row) => (
        <input key={row.id} type="hidden" name={rowField} value={row.id} />
      ))}
      <h2 id="bulk-confirm-title" ref={heading} tabIndex={-1}>
        {title}
      </h2>
      <FormSection>
        <p>{lead}</p>
        {children}
        <ul
          className="bulk-confirm-rows"
          aria-label={`${rowNoun.charAt(0).toUpperCase()}${rowNoun.slice(1)}s Selected`}
        >
          {rows.map((row) => (
            <li key={row.id}>{row.name}</li>
          ))}
        </ul>
      </FormSection>
      <FormActions submit={submit} busy={busy} sending={sending}>
        <a
          href={cancelTo}
          className="cap-btn"
          data-variant="link"
          onClick={(event) => {
            event.preventDefault();
            setDismissed(token);
          }}
        >
          Cancel
        </a>
      </FormActions>
    </Form>
  );
}
