import type { ReactNode } from "react";
import { Form, useNavigation, type FetcherWithComponents } from "react-router";
import { Stack } from "capsomer/react/stack";

/** Whether this form is the one being sent: the same intent and the same hidden ids. Another form on the page sending
 * leaves this one usable, so a Remove in flight never relabels an Add. */
export function isSending(
  formData: FormData | undefined,
  intent: string,
  fields: Record<string, string> = {},
): boolean {
  if (!formData || formData.get("intent") !== intent) return false;
  return Object.entries(fields).every(([name, value]) => formData.get(name) === value);
}

/** The page's navigation, or the fetcher's when the form posts through one: what is being sent now. */
export function useSending(
  intent: string,
  fields: Record<string, string> = {},
  fetcher?: FetcherWithComponents<unknown>,
): boolean {
  const navigation = useNavigation();
  const formData = fetcher
    ? fetcher.state === "idle"
      ? undefined
      : fetcher.formData
    : navigation.state === "idle"
      ? undefined
      : navigation.formData;
  return isSending(formData, intent, fields);
}

/** What a posted form says without showing it: the action it names, and the ids it is about. */
export function HiddenFields({
  intent,
  fields,
}: {
  intent: string;
  fields: Record<string, string>;
}) {
  return Object.entries({ intent, ...fields }).map(([name, value]) => (
    <input key={name} type="hidden" name={name} value={value} />
  ));
}

/**
 * A posted form that names its action in a hidden `intent` (the admin pages' create and update forms): its fields, then
 * one submit button, disabled while this form is sending. A form that adds shows `busy` while it sends. Given a fetcher,
 * it posts through it, so a page that reads `fetcher.data` shows the result.
 */
export function IntentForm({
  intent,
  fields = {},
  submit,
  busy,
  size,
  gap,
  fetcher,
  disabled,
  inline = false,
  quiet = false,
  children,
}: {
  intent: string;
  fields?: Record<string, string>;
  submit: string;
  busy?: string;
  size?: "sm";
  gap?: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;
  fetcher?: FetcherWithComponents<unknown>;
  disabled?: boolean;
  inline?: boolean;
  /** Not the page's primary action: a plain button, not the navy one. */
  quiet?: boolean;
  children?: ReactNode;
}) {
  const sending = useSending(intent, fields, fetcher);
  const FormComponent = fetcher ? fetcher.Form : Form;
  const button = (
    <button
      type="submit"
      disabled={disabled || sending}
      className="cap-btn"
      data-variant={size || quiet ? undefined : "primary"}
      data-size={size}
      // The second click of a double click can come before the button is drawn disabled.
      onClick={(event) => {
        if (event.detail > 1) event.preventDefault();
      }}
    >
      {sending && busy ? busy : submit}
    </button>
  );
  if (inline) {
    // One control and its button on a line (a row's Add reviewer): the same form, laid out as a cluster.
    return (
      <FormComponent method="post" noValidate className="cap-cluster">
        <HiddenFields intent={intent} fields={fields} />
        {children}
        {button}
      </FormComponent>
    );
  }
  return (
    <Stack as={FormComponent} method="post" noValidate gap={gap}>
      <HiddenFields intent={intent} fields={fields} />
      {children}
      <div className="cap-cluster">{button}</div>
    </Stack>
  );
}
