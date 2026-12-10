import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { AdminForm } from "~/components/admin-form";
import { AddPanel, FormSection, useAddPanel } from "~/components/form-layout";
import { Stack } from "capsomer/react/stack";
import { Text, Title } from "capsomer/react/text";
import { Empty } from "capsomer/react/empty";
import { Disclosure } from "capsomer/react/disclosure";
import { Field, TextField } from "capsomer/react/field";
import { useActionData } from "react-router";
import { AdminPage } from "~/components/admin-page";
import { ConfirmForm } from "~/components/confirm-form";
import { IntentForm } from "~/components/intent-form";
import type { Route } from "./+types/admin.editions.$editionId.judging.rubric";
import { pageTitle } from "~/lib/site-meta";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { requireChairEdition } from "~/lib/auth.server";
import { chairJudgingForm } from "~/lib/judging-form.server";
import { formError } from "~/lib/form.server";
import "capsomer/disclosure.css";
import {
  JUDGING_SCORES,
  JUDGING_SCORE_LABELS,
  JUDGING_SECTION_LABELS,
  JUDGING_SECTIONS,
} from "~/lib/vocab";
import { NativeSelect } from "capsomer/react/select-native";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Judging Rubric"));
}

export async function loader({ request, params }: Route.LoaderArgs) {
  const { actor, da, edition } = await requireChairEdition(request, params.editionId);
  return { edition, criteria: await da.judging.criteria(actor, edition.id) };
}

export async function action({ request, params }: Route.ActionArgs) {
  const { actor, judging, field } = await chairJudgingForm(request, params.editionId);
  const input = {
    section: field("section"),
    label: field("label"),
    description: field("description"),
  };
  try {
    switch (field("intent")) {
      case "defaults":
        await judging.loadDefaultRubric(actor, params.editionId);
        return { ok: "Standard rubric loaded." };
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

// The lowest and highest score with their words, as the score sheet shows them: "1 (poor) to 5 (excellent)".
const SCORE_RANGE = `${JUDGING_SCORES[0]} (${JUDGING_SCORE_LABELS[0].toLowerCase()}) to ${
  JUDGING_SCORES[JUDGING_SCORES.length - 1]
} (${JUDGING_SCORE_LABELS[JUDGING_SCORE_LABELS.length - 1].toLowerCase()})`;

// The three fields of one rubric item, shared by the add form and each item's own form.
function CriterionFields({
  id,
  criterion,
}: {
  id: string;
  criterion?: { section: string; label: string; description: string | null };
}) {
  return (
    <>
      <TextField
        id={`${id}-label`}
        name="label"
        label="Name"
        required
        defaultValue={criterion?.label}
      />
      <Field label="Group" id={`${id}-section`}>
        <NativeSelect
          name="section"
          defaultValue={criterion?.section ?? "content"}
          options={JUDGING_SECTIONS.map((section) => ({
            value: section,
            label: JUDGING_SECTION_LABELS[section],
          }))}
        />
      </Field>
      <Field label="What Judges Look For" id={`${id}-description`}>
        <textarea
          name="description"
          rows={2}
          defaultValue={criterion?.description ?? ""}
          className="cap-input"
        />
      </Field>
    </>
  );
}

export default function EditionJudgingRubric({ loaderData }: Route.ComponentProps) {
  const { edition, criteria } = loaderData;
  const actionData = useActionData<typeof action>();
  const status = useActionStatus(actionData);
  const add = useAddPanel(actionData);

  return (
    <AdminPage
      title="Judging Rubric"
      edition={edition}
      parent={{ label: "Judging", href: `/admin/editions/${edition.id}/judging` }}
      actions={
        <button type="button" className="cap-btn" data-variant="primary" onClick={add.show}>
          Add Item
        </button>
      }
    >
      <Text size="small" tone="muted">
        Each item is scored {SCORE_RANGE}.
      </Text>

      <FormStatus status={status} />

      <AddPanel open={add.open} title="Add Item" id="add-item">
        <AdminForm
          intent="add"
          submit="Add Item"
          busy="Adding..."
          onCancel={add.hide}
          post={actionData}
        >
          <FormSection title="Rubric Item">
            <CriterionFields id="new" />
          </FormSection>
        </AdminForm>
      </AddPanel>

      {criteria.length === 0 ? (
        <Empty
          kind="nothing-yet"
          title="The rubric is empty."
          action={<IntentForm intent="defaults" submit="Load the Standard Rubric" />}
        />
      ) : (
        JUDGING_SECTIONS.map((section) => {
          const items = criteria.filter((c) => c.section === section);
          return (
            <Stack as="section" gap={2} key={section}>
              <Title as="h2" size={5}>
                {JUDGING_SECTION_LABELS[section]}
              </Title>
              {items.length === 0 ? (
                <Text size="small" tone="muted">
                  No items in this group.
                </Text>
              ) : (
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
                              <CriterionFields id={criterion.id} criterion={criterion} />
                            </IntentForm>
                            <ConfirmForm
                              intent="remove"
                              fields={{ criterionId: criterion.id }}
                              label={`Remove ${criterion.label}`}
                              confirm={{
                                title: `Remove ${criterion.label}?`,
                                body: [
                                  "The criterion comes off the scoring form for every presentation. This cannot be undone.",
                                ],
                                action: "Remove Criterion",
                              }}
                            >
                              Remove
                            </ConfirmForm>
                          </Stack>
                        </Disclosure>
                      </Stack>
                    </li>
                  ))}
                </ul>
              )}
            </Stack>
          );
        })
      )}
    </AdminPage>
  );
}
