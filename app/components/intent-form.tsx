import type { ReactNode } from "react";
import { Form, useNavigation } from "react-router";
import { Stack } from "capsomer/react/stack";

/**
 * A posted form that names its action in a hidden `intent` (the admin pages' create and update forms): its fields, then
 * one submit button, disabled while any form on the page is sending. A form that adds shows `busy` while it sends.
 */
export function IntentForm({
  intent,
  fields = {},
  submit,
  busy,
  size,
  gap,
  children,
}: {
  intent: string;
  fields?: Record<string, string>;
  submit: string;
  busy?: string;
  size?: "sm";
  gap?: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;
  children: ReactNode;
}) {
  const submitting = useNavigation().state === "submitting";
  return (
    <Stack as={Form} method="post" noValidate gap={gap}>
      <input type="hidden" name="intent" value={intent} />
      {Object.entries(fields).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      {children}
      <div className="cap-cluster">
        <button
          type="submit"
          disabled={submitting}
          className="cap-btn"
          data-variant={size ? undefined : "primary"}
          data-size={size}
        >
          {submitting && busy ? busy : submit}
        </button>
      </div>
    </Stack>
  );
}
