import { Pill } from "capsomer/react/status";
import { MatrixKey, StatusMatrix, type MatrixCell } from "capsomer/react/status-matrix";
import { Text } from "capsomer/react/text";
import { plural } from "@drdustinedwards/site-helpers/text";
import "capsomer/status.css";
import "capsomer/table.css";
import "capsomer/status-matrix.css";
import type { Coverage, CoverageState } from "~/lib/judge-coverage";

const CELLS: Record<CoverageState, MatrixCell> = {
  scored: { tone: "ok", label: "Scored" },
  waiting: { tone: "info", label: "Assigned, not scored yet" },
};

// Each competition entry against each judge: a mark where a judge is seated, filled once scored. An entry short of
// judges leads the list and says how many more it needs.
export function JudgeCoverage({ coverage }: { coverage: Coverage }) {
  return (
    <>
      <MatrixKey
        items={[
          { tone: "ok", label: "Scored" },
          { tone: "info", label: "Assigned, not scored yet" },
        ]}
      />
      <StatusMatrix
        caption="Judges by presentation"
        columns={coverage.judges}
        emptyLabel="Not assigned"
        rows={coverage.rows.map((row) => ({
          id: row.id,
          text: row.label,
          name: (
            <>
              {row.label}
              {row.needs > 0 ? (
                <>
                  {" "}
                  <Pill tone="warn">{`Needs ${row.needs} more`}</Pill>
                </>
              ) : null}
            </>
          ),
          cells: Object.fromEntries(
            Object.entries(row.cells).map(([judgeId, state]) => [judgeId, CELLS[state]]),
          ),
        }))}
      />
      {coverage.hiddenOwn > 0 ? (
        <Text size="small" tone="muted">
          {plural(coverage.hiddenOwn, "presentation")} of yours{" "}
          {coverage.hiddenOwn === 1 ? "is" : "are"} left out: another chair or an admin seats its
          judges.
        </Text>
      ) : null}
    </>
  );
}
