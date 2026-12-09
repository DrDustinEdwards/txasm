import { useState, type ReactNode } from "react";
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

/** A key for an add form that changes after each successful post, so the form starts empty again: give it the
 * action's data and whether that data is a success. */
export function useResetKey(actionData: unknown, succeeded: boolean): number {
  const [seen, setSeen] = useState<{ data: unknown; count: number }>({
    data: actionData,
    count: 0,
  });
  if (actionData !== seen.data) {
    setSeen({ data: actionData, count: succeeded ? seen.count + 1 : seen.count });
  }
  return seen.count;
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
  children?: ReactNode;
}) {
  const sending = useSending(intent, fields, fetcher);
  const FormComponent = fetcher ? fetcher.Form : Form;
  if (inline) {
    // One control and its button on a line (a row's Add reviewer): the same form, laid out as a cluster.
    return (
      <FormComponent method="post" noValidate className="cap-cluster">
        <input type="hidden" name="intent" value={intent} />
        {Object.entries(fields).map(([name, value]) => (
          <input key={name} type="hidden" name={name} value={value} />
        ))}
        {children}
        <button
          type="submit"
          disabled={disabled || sending}
          className="cap-btn"
          data-variant={size ? undefined : "primary"}
          data-size={size}
        >
          {sending && busy ? busy : submit}
        </button>
      </FormComponent>
    );
  }
  return (
    <Stack as={FormComponent} method="post" noValidate gap={gap}>
      <input type="hidden" name="intent" value={intent} />
      {Object.entries(fields).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      {children}
      <div className="cap-cluster">
        <button
          type="submit"
          disabled={disabled || sending}
          className="cap-btn"
          data-variant={size ? undefined : "primary"}
          data-size={size}
        >
          {sending && busy ? busy : submit}
        </button>
      </div>
    </Stack>
  );
}
