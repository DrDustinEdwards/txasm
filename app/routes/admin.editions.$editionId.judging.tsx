import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { Banner } from "capsomer/react/banner";
import { Panel } from "capsomer/react/panel";
import { Stack } from "capsomer/react/stack";
import { Table } from "capsomer/react/table";
import { Text } from "capsomer/react/text";
import { RichText } from "capsomer/react/trusted-html";
import { Form, useActionData, useNavigation } from "react-router";
import { EditionPageHead } from "~/components/edition-page-head";
import type { Route } from "./+types/admin.editions.$editionId.judging";
import { pageTitle } from "~/lib/site-meta";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { requireChairEdition } from "~/lib/auth.server";
import { chairJudgingForm } from "~/lib/judging-form.server";
import { ConflictOfInterestError } from "~/lib/data-access";
import { MIN_JUDGES } from "~/lib/data-access/judging-model";
import { formError } from "~/lib/form.server";
import { competitionGroupLabel, DEFAULT_JUDGES_PER_ENTRY } from "~/lib/vocab";
import "capsomer/table.css";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Student award judging"));
}

export async function loader({ request, params }: Route.LoaderArgs) {
  const { actor, da, edition } = await requireChairEdition(request, params.editionId);
  const [board, criteria] = await Promise.all([
    da.judging.board(actor, edition.id),
    da.judging.criteria(actor, edition.id),
  ]);
  return { edition, board, hasRubric: criteria.length > 0 };
}

export async function action({ request, params }: Route.ActionArgs) {
  const { actor, judging, field } = await chairJudgingForm(request, params.editionId);
  const editionId = params.editionId;
  try {
    switch (field("intent")) {
      case "assign":
        if (!field("judgeId")) return { error: "Choose a judge." };
        await judging.assign(actor, {
          editionId,
          abstractId: field("abstractId"),
          judgeId: field("judgeId"),
        });
        return { ok: "Judge assigned." };
      case "unassign":
        await judging.unassign(actor, field("assignmentId"));
        return { ok: "Judge removed." };
      case "auto": {
        const result = await judging.autoAssign(actor, editionId, Number(field("perEntry")));
        const short = result.short
          ? ` ${result.short} still short: there are not enough judges without a conflict.`
          : "";
        return { ok: `${result.assigned} assignments made.${short}` };
      }
      case "institution":
        await judging.setJudgeInstitution(actor, {
          editionId,
          userId: field("userId"),
          institution: field("institution"),
        });
        return { ok: "Saved." };
      case "close":
      case "open":
        await judging.setClosed(actor, editionId, field("intent") === "close");
        return { ok: field("intent") === "close" ? "Judging is closed." : "Judging is open." };
      default:
        return { error: "Unknown action." };
    }
  } catch (error) {
    if (error instanceof ConflictOfInterestError) return { error: error.message };
    return formError(error);
  }
}

export default function EditionJudging({ loaderData }: Route.ComponentProps) {
  const { edition, board, hasRubric } = loaderData;
  const status = useActionStatus(useActionData<typeof action>());
  const submitting = useNavigation().state === "submitting";
  const base = `/admin/editions/${edition.id}`;
  const closed = !!board.closedAt;

  return (
    <Stack gap={6}>
      <EditionPageHead
        title="Student award judging"
        edition={edition}
        links={[
          { to: `${base}/judging/rubric`, label: "Rubric" },
          { to: `${base}/judging/results`, label: "Results" },
          { to: `${base}/roles`, label: "Add judges" },
        ]}
      />
      <FormStatus status={status} />
      {hasRubric ? null : (
        <Banner tone="crit">Judges cannot score yet. Set up the rubric first.</Banner>
      )}

      <Form method="post" className="cap-cluster">
        <Text>
          {board.entries.length} presentations in the competition, {board.judges.length} judges.
          Judging is {closed ? "closed: scores can no longer change" : "open"}.
        </Text>
        <button type="submit" name="intent" value={closed ? "open" : "close"} className="cap-btn">
          {closed ? "Open judging again" : "Close judging"}
        </button>
      </Form>

      <Panel title="Assign automatically">
        <Stack as={Form} method="post" gap={3}>
          <p className="small cap-muted">
            Each presentation gets this many judges, with the work shared evenly. A judge never gets
            their own abstract, their own student or a presenter from their own institution.
          </p>
          <div className="cap-cluster">
            <label htmlFor="perEntry" className="cap-field-label">
              Judges for each presentation
            </label>
            <input
              id="perEntry"
              name="perEntry"
              type="number"
              min={1}
              max={10}
              defaultValue={DEFAULT_JUDGES_PER_ENTRY}
              className="cap-input"
            />
            <button
              type="submit"
              name="intent"
              value="auto"
              disabled={submitting || closed}
              className="cap-btn"
              data-variant="primary"
            >
              Assign automatically
            </button>
          </div>
        </Stack>
      </Panel>

      <Stack as="section" gap={3}>
        <h2 className="subsection-title">Judges</h2>
        {board.judges.length === 0 ? (
          <p>No judges yet. Add them under Add judges.</p>
        ) : (
          <Table caption="Judges" captionHidden>
            <thead>
              <tr>
                <th scope="col">Judge</th>
                <th scope="col">Institution</th>
                <th scope="col">Assigned</th>
                <th scope="col">Scored</th>
              </tr>
            </thead>
            <tbody>
              {board.judges.map((judge) => (
                <tr key={judge.userId}>
                  <td>
                    {judge.name || judge.email}
                    {judge.name ? (
                      <Text as="span" size="small" tone="muted">
                        <br />
                        {judge.email}
                      </Text>
                    ) : null}
                  </td>
                  <td>
                    <Form method="post" className="cap-cluster">
                      <input type="hidden" name="userId" value={judge.userId} />
                      <input
                        name="institution"
                        defaultValue={judge.institution}
                        placeholder={judge.knownInstitutions[0] ?? "Not known"}
                        aria-label={`Institution of ${judge.name || judge.email}`}
                        className="cap-input"
                      />
                      <button
                        type="submit"
                        name="intent"
                        value="institution"
                        className="cap-btn"
                        data-variant="link"
                        data-size="sm"
                      >
                        Save
                      </button>
                    </Form>
                  </td>
                  <td>{judge.assigned}</td>
                  <td>{judge.scored}</td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Stack>

      <Stack as="section" gap={3}>
        <h2 className="subsection-title">Presentations</h2>
        {board.entries.length === 0 ? (
          <p>
            No accepted abstract is in the competition yet. Students enter on the abstract form.
          </p>
        ) : (
          <Table caption="Presentations in the competition" captionHidden>
            <thead>
              <tr>
                <th scope="col">Presentation</th>
                <th scope="col">Group</th>
                <th scope="col">Judges</th>
                <th scope="col">Add a judge</th>
              </tr>
            </thead>
            <tbody>
              {board.entries.map((entry) => (
                <tr key={entry.id}>
                  <td>
                    {entry.code ? <strong>{entry.code} </strong> : null}
                    <RichText as="span" html={entry.title} fallback="Untitled" />
                    <Text as="span" size="small" tone="muted">
                      <br />
                      {[entry.presenter, ...entry.institutions].filter(Boolean).join(" · ")}
                    </Text>
                  </td>
                  <td>{competitionGroupLabel(entry.level, entry.format)}</td>
                  <td>
                    {entry.judges.length < MIN_JUDGES ? (
                      <Text as="span" size="small" tone="crit">
                        Fewer than {MIN_JUDGES} judges
                      </Text>
                    ) : null}
                    {entry.judges.map((judge) => (
                      <Form method="post" key={judge.assignmentId} className="cap-cluster">
                        <input type="hidden" name="assignmentId" value={judge.assignmentId} />
                        <span>
                          {judge.name}
                          {judge.scored ? " (scored)" : ""}
                        </span>
                        <button
                          type="submit"
                          name="intent"
                          value="unassign"
                          className="cap-btn"
                          data-variant="link"
                          data-size="sm"
                        >
                          Remove <span className="cap-sr-only">{judge.name}</span>
                        </button>
                      </Form>
                    ))}
                    {entry.steppedAside.map((judge) => (
                      <Text size="small" tone="muted" key={judge.name}>
                        {judge.name} declared a conflict{judge.note ? `: ${judge.note}` : ""}
                      </Text>
                    ))}
                  </td>
                  <td>
                    {entry.free.length === 0 ? (
                      <Text as="span" size="small" tone="muted">
                        No one free
                      </Text>
                    ) : (
                      <Form method="post" className="cap-cluster">
                        <input type="hidden" name="abstractId" value={entry.id} />
                        <select
                          name="judgeId"
                          defaultValue=""
                          aria-label={`Judge for ${entry.code ?? entry.presenter}`}
                          className="cap-select"
                        >
                          <option value="">Choose a judge</option>
                          {entry.free.map((judge) => (
                            <option key={judge.userId} value={judge.userId}>
                              {judge.name}
                            </option>
                          ))}
                        </select>
                        <button
                          type="submit"
                          name="intent"
                          value="assign"
                          disabled={closed}
                          className="cap-btn"
                          data-size="sm"
                        >
                          Assign
                        </button>
                      </Form>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Stack>
    </Stack>
  );
}
