import type { ReactNode } from "react";
import { Disclosure } from "capsomer/react/disclosure";

/**
 * A visible label followed by the row's subject for screen readers only ("Edit" + "William Cody"), so the control's
 * name starts with the words on it (WCAG 2.5.3) and no two rows of a list share one name (2.4.6). For a Disclosure's
 * summary, a button or a link.
 */
export function WithSubject({ label, subject }: { label: string; subject: string }) {
  return (
    <>
      {label}
      <span className="cap-sr-only"> {subject}</span>
    </>
  );
}

/** A row's "Edit" disclosure: the label and the row's subject in its name, in the admin lists' small triangle style. */
export function EditDisclosure({
  label = "Edit",
  subject,
  variant,
  children,
}: {
  label?: string;
  subject: string;
  variant?: "card";
  children: ReactNode;
}) {
  return (
    <Disclosure
      summary={<WithSubject label={label} subject={subject} />}
      variant={variant}
      size="sm"
      marker="triangle"
    >
      {children}
    </Disclosure>
  );
}
