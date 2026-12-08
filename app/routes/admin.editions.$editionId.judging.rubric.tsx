import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { Panel } from "capsomer/react/panel";
import { Stack } from "capsomer/react/stack";
import { Text } from "capsomer/react/text";
import { Empty } from "capsomer/react/empty";
import { Disclosure } from "capsomer/react/disclosure";
import { Form, useActionData, useNavigation } from "react-router";
import { EditionPageHead } from "~/components/edition-page-head";
import type { Route } from "./+types/admin.editions.$editionId.judging.rubric";
import { pageTitle } from "~/lib/site-meta";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { requireChairEdition } from "~/lib/auth.server";
import { chairJudgingForm } from "~/lib/judging-form.server";
import { formError } from "~/lib/form.server";
import "capsomer/disclosure.css";
import { JUDGING_SECTION_LABELS, JUDGING_SECTIONS } from "~/lib/vocab";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Judging rubric"));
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
        return { ok: "Item added." };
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
      <div className="cap-grid" data-cols="2">
        <Stack gap={2}>
          <label htmlFor={`${id}-label`} className="cap-field-label">
            Name
          </label>
          <input
            id={`${id}-label`}
            name="label"
            required
            defaultValue={criterion?.label}
            className="cap-input"
          />
        </Stack>
        <Stack gap={2}>
          <label htmlFor={`${id}-section`} className="cap-field-label">
            Group
          </label>
          <select
            id={`${id}-section`}
            name="section"
            defaultValue={criterion?.section ?? "content"}
            className="cap-select"
          >
            {JUDGING_SECTIONS.map((section) => (
              <option key={section} value={section}>
                {JUDGING_SECTION_LABELS[section]}
              </option>
            ))}
          </select>
        </Stack>
      </div>
      <Stack gap={2}>
        <label htmlFor={`${id}-description`} className="cap-field-label">
          What judges look for
        </label>
        <textarea
          id={`${id}-description`}
          name="description"
          rows={2}
          defaultValue={criterion?.description ?? ""}
          className="cap-input"
        />
      </Stack>
    </>
  );
}

export default function EditionJudgingRubric({ loaderData }: Route.ComponentProps) {
  const { edition, criteria } = loaderData;
  const status = useActionStatus(useActionData<typeof action>());
  const submitting = useNavigation().state === "submitting";

  return (
    <div className="form-page cap-stack" data-gap="6">
      <EditionPageHead
        title="Judging rubric"
        edition={edition}
        links={[{ to: `/admin/editions/${edition.id}/judging`, label: "Judging" }]}
      >
        <Text size="small" tone="muted">
          Judges score every item from 1 (poor) to 5 (excellent). A presentation&apos;s total is the
          sum of its items.
        </Text>
      </EditionPageHead>
      <FormStatus status={status} />

      {criteria.length === 0 ? (
        <Empty
          kind="nothing-yet"
          title="The rubric is empty. Start from the standard one, or add your own items below."
          action={
            <Form method="post">
              <button
                type="submit"
                name="intent"
                value="defaults"
                disabled={submitting}
                className="cap-btn"
                data-variant="primary"
              >
                Load the standard rubric
              </button>
            </Form>
          }
        />
      ) : (
        JUDGING_SECTIONS.map((section) => {
          const items = criteria.filter((c) => c.section === section);
          return (
            <Stack as="section" gap={2} key={section}>
              <h2 className="subsection-title">{JUDGING_SECTION_LABELS[section]}</h2>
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
                          <Stack as={Form} method="post" gap={3}>
                            <input type="hidden" name="criterionId" value={criterion.id} />
                            <CriterionFields id={criterion.id} criterion={criterion} />
                            <div className="cap-cluster">
                              <button type="submit" name="intent" value="save" className="cap-btn">
                                Save
                              </button>
                              <button
                                type="submit"
                                name="intent"
                                value="remove"
                                formNoValidate
                                className="cap-btn"
                                data-variant="link"
                              >
                                Remove<span className="cap-sr-only"> {criterion.label}</span>
                              </button>
                            </div>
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

      <Panel title="Add an item">
        <Stack as={Form} method="post" gap={3}>
          <CriterionFields id="new" />
          <button
            type="submit"
            name="intent"
            value="add"
            disabled={submitting}
            className="cap-btn"
            data-variant="primary"
          >
            Add item
          </button>
        </Stack>
      </Panel>
    </div>
  );
}
