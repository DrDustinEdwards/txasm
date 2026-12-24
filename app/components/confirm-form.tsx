import type { ReactNode } from "react";
import { Form, type FetcherWithComponents } from "react-router";
import { confirmSubmit } from "capsomer/behavior/confirm-dialog";
import { useSending } from "./intent-form";

type ActionProps = {
  intent: string;
  /** The hidden fields the action reads, such as { sponsorId: sponsor.id }. */
  fields: Record<string, string>;
  variant?: "link" | "danger" | "primary" | "default";
  disabled?: boolean;
  /** The button's accessible name, where its text alone does not name the row. */
  label?: string;
  /** A tooltip on the button, such as why it is disabled. */
  title?: string;
  /** Another route's action to post to. */
  action?: string;
  fetcher?: FetcherWithComponents<unknown>;
  /** Fields the person fills in before the button (a reason, a note), sent with the hidden ones. */
  controls?: ReactNode;
  /** The page stays where it is scrolled, for a row far down a long list. */
  keepScroll?: boolean;
  children: ReactNode;
};

/** A row's action that asks first: a post form with its intent and ids as hidden fields, and one small button that
 * opens Capsomer's confirm dialog before it sends. Every remove, cancel, clear and delete in the admin is this. The button
 * is disabled while its own post is sending; given a fetcher, the form posts through it. */
export function ConfirmForm(
  props: ActionProps & {
    /** The dialog, as Capsomer's confirmSubmit takes it: its question and the confirm button's words, and what else. */
    confirm: Parameters<typeof confirmSubmit>[1];
  },
) {
  return <ActionForm {...props} />;
}

/** A row's action that needs no question (check in, mark paid, show again): the same form, sent at once. */
export function RowAction(props: ActionProps) {
  return <ActionForm {...props} />;
}

function ActionForm({
  intent,
  fields,
  confirm,
  variant = "link",
  disabled,
  label,
  title,
  action,
  fetcher,
  controls,
  keepScroll,
  children,
}: ActionProps & { confirm?: Parameters<typeof confirmSubmit>[1] }) {
  const sending = useSending(intent, fields, fetcher);
  const FormComponent = fetcher ? fetcher.Form : Form;
  const button = (
    <button
      type="submit"
      disabled={disabled || sending}
      aria-label={label}
      title={title}
      onClick={confirm ? (e) => confirmSubmit(e, confirm) : undefined}
      className="cap-btn"
      data-variant={variant === "default" ? undefined : variant}
      data-size="sm"
    >
      {children}
    </button>
  );
  return (
    <FormComponent
      method="post"
      action={action}
      preventScrollReset={keepScroll}
      className={controls ? "cap-stack" : undefined}
    >
      <input type="hidden" name="intent" value={intent} />
      {Object.entries(fields).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      {controls}
      {controls ? <div>{button}</div> : button}
    </FormComponent>
  );
}
