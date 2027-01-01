import { Banner } from "capsomer/react/banner";
import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { AdminForm } from "~/components/admin-form";
import { AddPanel, FormSection, useAddPanel, PanelButton } from "~/components/form-layout";
import { Stack } from "capsomer/react/stack";
import { Text, Title } from "capsomer/react/text";
import { Empty } from "capsomer/react/empty";
import { Disclosure } from "capsomer/react/disclosure";
import { Field, TextField } from "capsomer/react/field";
import { useActionData } from "react-router";
import { AdminPage } from "~/components/admin-page";
import { JudgingTabs } from "~/components/judging-lists";
import { ConfirmForm } from "~/components/confirm-form";
import { IntentForm } from "~/components/intent-form";
import type { Route } from "./+types/admin.editions.$editionId.judging.rubric";
import { pageTitle } from "~/lib/site-meta";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { requireChairEdition } from "~/lib/auth.server";
import { chairJudgingForm } from "~/lib/judging-form.server";
import { formError } from "~/lib/form.server";
import "capsomer/disclosure.css";
import { RUBRIC_KINDS, RUBRIC_SECTION_LABELS, RUBRICS } from "~/lib/rubrics";
import { NativeSelect } from "capsomer/react/select-native";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Judging Rubric"));
}

export async function loader({ request, params }: Route.LoaderArgs) {
  const { actor, da, edition } = await requireChairEdition(request, params.editionId);
  const [criteria, locks] = await Promise.all([
    da.judging.criteria(actor, edition.id),
    da.judging.rubricLocks(actor, edition.id),
  ]);
  return { edition, criteria, locks };
}

export async function action({ request, params }: Route.ActionArgs) {
  const { actor, judging, field } = await chairJudgingForm(request, params.editionId);
  const input = {
    group: field("group"),
    label: field("label"),
    description: field("description"),
    levels: field("levels"),
  };
  try {
    switch (field("intent")) {
      case "defaults":
        await judging.loadDefaultRubric(actor, params.editionId);
        return { ok: "Standard rubrics loaded." };
      case "add":
        await judging.addCriterion(actor, params.editionId, input);
        return { ok: "Item added.", added: true };
      case "save":
        await judging.updateCriterion(actor, field("criterionId"), input);
        return { ok: "Saved." };
      case "remove":
        await judging.removeCriterion(actor, field("criterionId"));
        return { ok: "Item removed." };
      default:
        return { error: "Unknown action." };
    }
  } catch (error) {
    return formError(error);
  }
}

const GROUP_OPTIONS = RUBRIC_KINDS.flatMap((kind) =>
  RUBRICS[kind].sections.map((section) => ({
    value: `${kind}:${section}`,
    label: `${RUBRICS[kind].label}: ${RUBRIC_SECTION_LABELS[section]}`,
  })),
);

type Item = Route.ComponentProps["loaderData"]["criteria"][number];

// The fields of one rubric item, shared by the add form and each item's own form. Once the rubric has scores only what
// judges look for can change.
function CriterionFields({
  id,
  criterion,
  scored = false,
}: {
  id: string;
  criterion?: Item;
  scored?: boolean;
}) {
  const group = criterion ? `${criterion.rubric}:${criterion.section}` : GROUP_OPTIONS[0]?.value;
  return (
    <>
      <TextField
        id={`${id}-label`}
        name="label"
        label="Name"
        required
        readOnly={scored}
        defaultValue={criterion?.label}
      />
      {scored ? (
        <input type="hidden" name="group" value={group} />
      ) : (
        <Field label="Rubric and Group" id={`${id}-group`}>
          <NativeSelect name="group" defaultValue={group} options={GROUP_OPTIONS} />
        </Field>
      )}
      <Field label="What Judges Look For" id={`${id}-description`}>
        <textarea
          name="description"
          rows={2}
          defaultValue={criterion?.description ?? ""}
          className="cap-input"
        />
      </Field>
      <Field
        label="What Each Score Means"
        id={`${id}-levels`}
        help="Optional. One line for each score, lowest first."
      >
        <textarea
          name="levels"
          rows={5}
          readOnly={scored}
          defaultValue={criterion?.levels?.join("\n") ?? ""}
          className="cap-input"
        />
      </Field>
    </>
  );
}

export default function EditionJudgingRubric({ loaderData }: Route.ComponentProps) {
  const { edition, criteria, locks } = loaderData;
  const actionData = useActionData<typeof action>();
  const status = useActionStatus(actionData);
  const add = useAddPanel(actionData, "add");
  const addOpen = add.open && !locks.closed;

  return (
    <AdminPage
      title="Judging"
      current="Rubric"
      edition={edition}
      parent={{ label: "Judging", href: `/admin/editions/${edition.id}/judging` }}
      actions={
        <PanelButton panel={{ ...add, open: addOpen }} primary disabled={locks.closed}>
          Add Item
        </PanelButton>
      }
    >
      <JudgingTabs editionId={edition.id} tab="rubric" />
      <Text size="small" tone="muted">
        Posters are scored with the poster rubric and talks with the oral rubric.
      </Text>

      <FormStatus status={status} />
      {locks.closed ? (
        <Banner tone="info">Judging is closed, so the rubrics can no longer change.</Banner>
      ) : null}

      <AddPanel open={addOpen} title="Add Item" id="add-item">
        <AdminForm
          intent="add"
          submit="Add Item"
          busy="Adding..."
          onCancel={add.hide}
          post={actionData}
        >
          <FormSection>
            <CriterionFields id="new" />
          </FormSection>
        </AdminForm>
      </AddPanel>

      {RUBRIC_KINDS.map((kind) => {
        const own = criteria.filter((c) => c.rubric === kind);
        const { label, min, max, sections } = RUBRICS[kind];
        const scored = locks.scored.includes(kind);
        return (
          <Stack as="section" gap={3} key={kind}>
            <Title as="h2" size={4}>
              {label}
            </Title>
            {own.length === 0 ? (
              <Empty
                kind="nothing-yet"
                title={`The ${label.toLowerCase()} is empty.`}
                action={
                  locks.closed ? null : (
                    <IntentForm intent="defaults" submit="Load the Standard Rubric" />
                  )
                }
              />
            ) : (
              <Text size="small" tone="muted">
                Each item is scored {min} to {max}, out of {own.length * max} in all.
                {scored && !locks.closed
                  ? " Judges have started scoring, so only what judges look for can still change."
                  : ""}
              </Text>
            )}
            {sections.map((section) => {
              const items = own.filter((c) => c.section === section);
              return items.length === 0 ? null : (
                <Stack gap={2} key={section}>
                  <Title as="h3" size={5}>
                    {RUBRIC_SECTION_LABELS[section]}
                  </Title>
                  <ul className="divided">
                    {items.map((criterion) => (
                      <li key={criterion.id} className="row-pad">
                        <Stack gap={2}>
                          <Stack gap={1}>
                            <strong>{criterion.label}</strong>
                            {criterion.description ? (
                              <Text as="span" size="small" tone="muted">
                                {criterion.description}
                              </Text>
                            ) : null}
                          </Stack>
                          {locks.closed ? null : (
                            <Disclosure
                              summary={
                                <>
                                  Edit<span className="cap-sr-only"> {criterion.label}</span>
                                </>
                              }
                              size="sm"
                              marker="triangle"
                            >
                              <Stack gap={3}>
                                <IntentForm
                                  intent="save"
                                  fields={{ criterionId: criterion.id }}
                                  submit="Save"
                                  size="sm"
                                  gap={3}
                                >
                                  <CriterionFields
                                    id={criterion.id}
                                    criterion={criterion}
                                    scored={scored}
                                  />
                                </IntentForm>
                                {scored ? null : (
                                  <ConfirmForm
                                    intent="remove"
                                    fields={{ criterionId: criterion.id }}
                                    label={`Remove ${criterion.label}`}
                                    confirm={{
                                      title: `Remove ${criterion.label}?`,
                                      body: [
                                        "The item comes off the scoring form for every presentation. This cannot be undone.",
                                      ],
                                      action: "Remove Item",
                                    }}
                                  >
                                    Remove
                                  </ConfirmForm>
                                )}
                              </Stack>
                            </Disclosure>
                          )}
                        </Stack>
                      </li>
                    ))}
                  </ul>
                </Stack>
              );
            })}
          </Stack>
        );
      })}
    </AdminPage>
  );
}
