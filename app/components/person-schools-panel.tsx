import { Check, TextField } from "capsomer/react/field";
import { Panel } from "capsomer/react/panel";
import { Text } from "capsomer/react/text";
import { AdminForm } from "~/components/admin-form";
import { ConfirmForm } from "~/components/confirm-form";
import { PanelButton, useAddPanel } from "~/components/form-layout";
import { errorFor } from "~/lib/field-errors";
import { schoolYears } from "~/lib/person-schools";

interface School {
  id: string;
  institution: string;
  fromYear: number | null;
  toYear: number | null;
}

/** The schools a person used to be at or holds besides the current one, with the form to add and remove them. */
export function SchoolsPanel({
  schools,
  personName,
  merged,
  errors,
  post,
}: {
  schools: School[];
  personName: string;
  merged: boolean;
  errors: Parameters<typeof errorFor>[0];
  post: Parameters<typeof useAddPanel>[0];
}) {
  const add = useAddPanel(post, "addSchool");
  return (
    <Panel title="Other Schools" headingId="schools-heading">
      {schools.length === 0 ? (
        <Text tone="muted">
          No other school is recorded. Add a school they were at before, or hold as well, and a name
          printed there finds this person.
        </Text>
      ) : (
        <ul className="divided" aria-label="Other Schools">
          {schools.map((sc) => (
            <li key={sc.id} className="row-pad">
              {sc.institution}{" "}
              <Text as="span" size="small" tone="muted">
                {schoolYears(sc)}
              </Text>{" "}
              {merged ? null : (
                <ConfirmForm
                  intent="removeSchool"
                  fields={{ schoolId: sc.id }}
                  variant="default"
                  label={`Remove ${sc.institution} from ${personName}`}
                  confirm={{
                    title: `Remove ${sc.institution}?`,
                    body: ["Names printed at that school stop pointing to this person."],
                    action: "Remove",
                  }}
                >
                  Remove
                </ConfirmForm>
              )}
            </li>
          ))}
        </ul>
      )}
      {merged ? null : add.open ? (
        <AdminForm
          intent="addSchool"
          submit="Add School"
          busy="Adding..."
          onCancel={add.hide}
          errors={errors}
          post={post}
        >
          <TextField
            id="institution-other"
            name="institution"
            label="School"
            required
            error={errorFor(errors, "institution")}
          />
          <Check name="current" label="This is where they are now" />
          <TextField id="fromYear" name="fromYear" label="First Year" inputMode="numeric" />
          <TextField id="toYear" name="toYear" label="Last Year" inputMode="numeric" />
        </AdminForm>
      ) : (
        <div>
          <PanelButton panel={add}>Add School</PanelButton>
        </div>
      )}
    </Panel>
  );
}
