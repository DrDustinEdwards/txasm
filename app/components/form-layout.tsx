import { useState, type ReactNode } from "react";
import { useLocation, useNavigation } from "react-router";
import { ButtonLink } from "capsomer/react/link";
import { Stack } from "capsomer/react/stack";
import { Text, Title } from "capsomer/react/text";
import { flipped } from "~/components/row-edit";
import "~/styles/admin-forms.css";

/**
 * The one layout of an admin form: a single column about 640 px wide, in sections under plain headings, then a bar
 * with the one primary button and a plain Cancel. Every admin page that edits something is built from these parts.
 *
 * The rule for add and edit, on every admin page: a form of about six fields or fewer opens on demand, as a panel over
 * its list (an Add button in the page header) or under its row (the row's Edit button), and closes on Cancel or a good
 * save. A longer form has a page of its own, with a back link in its breadcrumb, which the list's Add button and the
 * row's Edit button open. No form sits open under a list.
 */

/** A group of related fields under a plain heading, with a line of help only where the group needs one. */
export function FormSection({
  title,
  id,
  help,
  children,
}: {
  /** Left out where the form is one section under its own heading (a panel's). */
  title?: string;
  id?: string;
  help?: ReactNode;
  children: ReactNode;
}) {
  const headingId = id && title ? `${id}-title` : undefined;
  return (
    <section className="form-section" id={id} aria-labelledby={headingId}>
      {title || help ? (
        <div className="form-section-head">
          {title ? <h2 id={headingId}>{title}</h2> : null}
          {help ? (
            <Text size="small" tone="muted">
              {help}
            </Text>
          ) : null}
        </div>
      ) : null}
      <div className="form-fields">{children}</div>
    </section>
  );
}

/** Two fields that are a true pair (starts and ends, city and state): side by side where there is room. */
export function FieldPair({ children }: { children: ReactNode }) {
  return <div className="field-pair">{children}</div>;
}

/**
 * The bar at the foot of a form: the one primary button, then a plain Cancel (a link to where the form came from, or a
 * button that closes its panel). On a long form it sticks to the bottom of the page's scrolling area.
 */
export function FormActions({
  submit,
  busy,
  sending = false,
  disabled = false,
  cancelTo,
  onCancel,
  sticky = false,
  quiet = false,
  children,
}: {
  submit: string;
  busy?: string;
  sending?: boolean;
  disabled?: boolean;
  cancelTo?: string;
  onCancel?: () => void;
  sticky?: boolean;
  /** The button is not the page's primary action (a second form on a page whose main action is another): a plain button. */
  quiet?: boolean;
  /** Anything else the bar carries, after Cancel (a note on what the button does). */
  children?: ReactNode;
}) {
  return (
    <div className="form-bar" data-sticky={sticky ? "" : undefined}>
      <button
        type="submit"
        className="cap-btn"
        data-variant={quiet ? undefined : "primary"}
        disabled={disabled || sending}
        aria-busy={sending || undefined}
      >
        {sending && busy ? busy : submit}
      </button>
      {cancelTo ? (
        <ButtonLink to={cancelTo} variant="link">
          Cancel
        </ButtonLink>
      ) : onCancel ? (
        <button type="button" className="cap-btn" data-variant="link" onClick={onCancel}>
          Cancel
        </button>
      ) : null}
      {children}
    </div>
  );
}

/** The section list of a long settings page: anchor links to its sections, a rail on a wide screen and a row on a phone. */
function SectionNav({
  sections,
  label = "On This Page",
}: {
  sections: readonly { id: string; label: string }[];
  label?: string;
}) {
  return (
    <nav className="section-nav" aria-label={label}>
      <p className="section-nav-title">{label}</p>
      <ul>
        {sections.map((section) => (
          <li key={section.id}>
            <a href={`#${section.id}`}>{section.label}</a>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** A page of sections with their list beside it where there is room. */
export function SectionedPage({
  sections,
  children,
}: {
  sections: readonly { id: string; label: string }[];
  children: ReactNode;
}) {
  return (
    <div className="sectioned-page">
      <SectionNav sections={sections} />
      <div className="sectioned-body">{children}</div>
    </div>
  );
}

/** The foot of a detail page: what ends or removes the record, set apart from the safe actions and named for what it does. */
export function DangerSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="danger-section" aria-labelledby="danger-title">
      <h2 id="danger-title">{title}</h2>
      {children}
    </section>
  );
}

/** What is open on a page. A finished post closes only what it saved (`afterSave` gets its form): another form keeps its
 * unsaved text, and a refusal closes nothing. A move to another record's page starts again, so no form keeps the last
 * record's values. `actionData` is the page's own. */
function usePanels<T>(actionData: unknown, initial: T, afterSave: (form: FormData, now: T) => T) {
  const navigation = useNavigation();
  const { pathname } = useLocation();
  const sent = (navigation.state !== "idle" && navigation.formData) || null;
  const [open, setOpen] = useState(initial);
  const [was, setWas] = useState({ sent, pathname });
  if (was.sent !== sent || was.pathname !== pathname) {
    setWas({ sent, pathname });
    const saved = was.sent;
    const refused =
      actionData != null &&
      typeof actionData === "object" &&
      ("error" in actionData || "fieldErrors" in actionData);
    if (was.pathname !== pathname) setOpen(initial);
    else if (saved && !sent && !refused) setOpen((now) => afterSave(saved, now));
  }
  return [open, setOpen] as const;
}

/** Whether this post came from the add form of `intent`: the same intent with a row's `id` is that row's form. */
export const isAddOf = (form: FormData, intent: string) =>
  form.get("intent") === intent && !form.has("id");

/** The rows still open once this form is saved: all but the one whose id it carries. */
export function openAfter(form: FormData, open: ReadonlySet<string>): ReadonlySet<string> {
  const posted = new Set(form.values());
  return new Set([...open].filter((id) => !posted.has(id)));
}

/** The state of an add panel that opens on demand: the page's Add button opens it, and Cancel or a good save of its own
 * form (the one that posts `intent`) closes it. */
export function useAddPanel(actionData: unknown, intent: string, initial = false) {
  const [open, setOpen] = usePanels(
    actionData,
    initial,
    (form, now) => now && !isAddOf(form, intent),
  );
  return { open, show: () => setOpen(true), hide: () => setOpen(false) };
}

const NO_ROWS: ReadonlySet<string> = new Set();

/** The set of rows whose edit panel is open; a good save closes its own row. */
export function useEditPanels(actionData: unknown) {
  const [open, setOpen] = usePanels(actionData, NO_ROWS, openAfter);
  return { open, toggle: (id: string) => setOpen(flipped(id)) };
}

/** The panel an Add button opens above a list: its heading, the form, no page of its own. For forms of about six fields or fewer. */
export function AddPanel({
  open,
  title,
  id,
  children,
}: {
  open: boolean;
  title: string;
  id?: string;
  children: ReactNode;
}) {
  if (!open) return null;
  return (
    <section className="add-panel" id={id} aria-label={title}>
      <h2>{title}</h2>
      {children}
    </section>
  );
}

/** A part of a page that holds several lists: its heading with what belongs beside it (a count, an Add button), then its content. */
export function ListSection({
  id,
  title,
  aside,
  children,
}: {
  id: string;
  title: string;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Stack as="section" gap={3} aria-labelledby={id}>
      <div className="list-section-head">
        <Title as="h2" size={4} id={id}>
          {title}
        </Title>
        {aside}
      </div>
      {children}
    </Stack>
  );
}

/** The page's button that opens an add or edit panel. It goes while the panel is open, so the page has one primary button: the panel's own. */
export function PanelButton({
  panel,
  primary = false,
  disabled = false,
  children,
}: {
  panel: { open: boolean; show: () => void };
  primary?: boolean;
  disabled?: boolean;
  children: ReactNode;
}) {
  if (panel.open) return null;
  return (
    <button
      type="button"
      className="cap-btn"
      data-variant={primary ? "primary" : undefined}
      disabled={disabled}
      onClick={panel.show}
    >
      {children}
    </button>
  );
}
