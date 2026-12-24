import { Check, Field, FieldSet } from "capsomer/react/field";
import { NativeSelect } from "capsomer/react/select-native";
import { AdminForm } from "~/components/admin-form";
import { AddPanel, FormSection } from "~/components/form-layout";
import { PLAN_PART_LABELS, type PlanPart } from "~/lib/planning";

/** The panel that copies another meeting's plan into the parts of this one that are still empty. */
export function CopyPlanPanel({
  panel,
  sources,
  parts,
}: {
  panel: { open: boolean; hide: () => void };
  sources: readonly { id: string; name: string }[];
  parts: readonly PlanPart[];
}) {
  return (
    <AddPanel open={panel.open} title="Copy Another Meeting's Plan" id="copy-plan">
      <AdminForm intent="copy" submit="Copy Plan" busy="Copying..." onCancel={panel.hide}>
        <FormSection help="Due dates move to fit this meeting. Finished tasks start again, and links, actual amounts, and headcounts are left out.">
          <Field label="Meeting" id="copy-from">
            <NativeSelect
              id="copy-from"
              name="from"
              options={sources.map((source) => ({ value: source.id, label: source.name }))}
            />
          </Field>
          <FieldSet legend="Copy">
            {parts.map((part) => (
              <Check
                key={part}
                name="part"
                value={part}
                defaultChecked
                label={PLAN_PART_LABELS[part]}
              />
            ))}
          </FieldSet>
          {parts.includes("tasks") ? (
            <Check name="owners" label="Keep the Owner of Each Task" />
          ) : null}
        </FormSection>
      </AdminForm>
    </AddPanel>
  );
}
