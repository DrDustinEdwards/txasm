import type { ReactNode } from "react";
import { Form } from "react-router";
import { confirmSubmit } from "capsomer/behavior/confirm-dialog";

/** A row's action that asks first: a post form with its intent and ids as hidden fields, and one small button that
 * opens Capsomer's confirm dialog before it sends. Every remove, cancel, clear and delete in the admin is this. */
export function ConfirmForm({
  intent,
  fields,
  confirm,
  variant = "link",
  disabled,
  label,
  children,
}: {
  intent: string;
  /** The hidden fields the action reads, such as { sponsorId: sponsor.id }. */
  fields: Record<string, string>;
  /** The dialog, as Capsomer's confirmSubmit takes it: its question and the confirm button's words, and what else. */
  confirm: Parameters<typeof confirmSubmit>[1];
  variant?: "link" | "danger" | "primary";
  disabled?: boolean;
  /** The button's accessible name, where its text alone does not name the row. */
  label?: string;
  children: ReactNode;
}) {
  return (
    <Form method="post">
      <input type="hidden" name="intent" value={intent} />
      {Object.entries(fields).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      <button
        type="submit"
        disabled={disabled}
        aria-label={label}
        onClick={(e) => confirmSubmit(e, confirm)}
        className="cap-btn"
        data-variant={variant}
        data-size="sm"
      >
        {children}
      </button>
    </Form>
  );
}
