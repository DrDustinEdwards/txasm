import { useState } from "react";
import { AdminForm } from "~/components/admin-form";
import { AddPanel, PanelButton, useAddPanel, useEditPanels } from "~/components/form-layout";
import { ListSection } from "~/components/list-section";
import { LinkFields } from "~/components/plan-fields";
import { PlanEditor, PlanRow } from "~/components/planning-page";
import type { FieldError } from "~/lib/field-errors";

/** The documents a meeting keeps elsewhere: a row of links, and a list to change them in. */
export function PlanLinks({
  links,
  errors,
  post,
}: {
  links: readonly { id: string; label: string; url: string }[];
  errors: FieldError[];
  post: unknown;
}) {
  const add = useAddPanel(post, "save-link");
  const { open, toggle } = useEditPanels(post);
  const [changing, setChanging] = useState(false);
  const listing = changing && links.length > 0;
  return (
    <ListSection
      id="links-heading"
      title="Links"
      aside={
        <div className="cap-cluster">
          {links.length > 0 ? (
            <button
              type="button"
              className="cap-btn"
              aria-expanded={changing}
              onClick={() => setChanging(!changing)}
            >
              {changing ? "Done" : "Edit"}
              <span className="cap-sr-only"> links</span>
            </button>
          ) : null}
          <PanelButton panel={add}>Add Link</PanelButton>
        </div>
      }
    >
      <AddPanel open={add.open} title="Add Link" id="add-link">
        <AdminForm
          intent="save-link"
          submit="Add Link"
          busy="Adding..."
          onCancel={add.hide}
          errors={errors}
          scope="-link"
          post={post}
        >
          <LinkFields errors={errors} />
        </AdminForm>
      </AddPanel>
      {listing ? (
        <ul className="plan-list">
          {links.map((link) => (
            <PlanRow
              key={link.id}
              name={link.label}
              open={open.has(link.id)}
              onToggle={() => toggle(link.id)}
              editor={
                <PlanEditor
                  id={link.id}
                  name={link.label}
                  noun="Link"
                  kind="link"
                  onCancel={() => toggle(link.id)}
                  errors={errors}
                  post={post}
                >
                  <LinkFields row={link} errors={errors} />
                </PlanEditor>
              }
            >
              <span className="plan-name">{link.label}</span>
              <span className="plan-note">{link.url}</span>
            </PlanRow>
          ))}
        </ul>
      ) : links.length > 0 ? (
        <ul className="plan-links">
          {links.map((link) => (
            <li key={link.id}>
              <a href={link.url} target="_blank" rel="noopener noreferrer">
                {link.label}
                <span className="cap-sr-only"> (opens in a new tab)</span>
              </a>
            </li>
          ))}
        </ul>
      ) : null}
    </ListSection>
  );
}
