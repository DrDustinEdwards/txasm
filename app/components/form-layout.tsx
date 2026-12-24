import { useState, type ReactNode } from "react";
import { useNavigation } from "react-router";
import { ButtonLink } from "capsomer/react/link";
import { Text } from "capsomer/react/text";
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
 * button that closes its panel). On a long form it sticks to the bottom of the screen, above the phone's tab bar.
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

/** What a post that finished without a refusal does to an open panel: it closes. A refusal leaves it open, with its
 * message. `actionData` is the page's own. */
function useClosesOnSuccess(actionData: unknown, close: () => void) {
  const navigation = useNavigation();
  const posting = navigation.state !== "idle" && navigation.formData != null;
  const [was, setWas] = useState(false);
  if (posting !== was) {
    setWas(posting);
    const refused =
      actionData != null &&
      typeof actionData === "object" &&
      ("error" in actionData || "fieldErrors" in actionData);
    if (was && !posting && !refused) close();
  }
}

/** The state of an add panel that opens on demand: the page's Add button opens it, Cancel or a good save closes it. */
export function useAddPanel(actionData: unknown, initial = false) {
  const [open, setOpen] = useState(initial);
  useClosesOnSuccess(actionData, () => setOpen(false));
  return { open, show: () => setOpen(true), hide: () => setOpen(false) };
}

/** The set of rows whose edit panel is open, closed again by a good save. */
export function useEditPanels(actionData: unknown, initial: readonly string[] = []) {
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set(initial));
  useClosesOnSuccess(actionData, () => setOpen(new Set()));
  const toggle = (id: string) =>
    setOpen((now) => {
      const next = new Set(now);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  return { open, toggle };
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
