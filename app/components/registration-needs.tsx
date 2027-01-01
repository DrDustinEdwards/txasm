import { DataTable } from "capsomer/react/table";
import { Stack } from "capsomer/react/stack";
import { Text, Title } from "capsomer/react/text";
import { plural } from "@drdustinedwards/site-helpers/text";
import "capsomer/table.css";
import type { AnswerCounts, Needs } from "~/lib/registration-needs";

const ANSWER_COLUMNS = [
  { key: "answer", header: "Answer", cell: (row: AnswerCounts["groups"][number]) => row.answer },
  {
    key: "count",
    header: "People",
    num: true,
    cell: (row: AnswerCounts["groups"][number]) => row.count,
  },
];

function Answers({
  id,
  title,
  counts,
  active,
}: {
  id: string;
  title: string;
  counts: AnswerCounts;
  active: number;
}) {
  return (
    <Stack as="section" gap={2} aria-labelledby={id}>
      <Title as="h3" size={5} id={id}>
        {title}
      </Title>
      <Text size="small" tone="muted">
        {`${counts.answered} of ${plural(active, "registration")} answered`}
        {counts.none > 0 ? `, ${counts.none} saying none` : ""}. Each answer is shown as it was
        typed; ones typed the same way are counted together.
      </Text>
      {counts.groups.length > 0 ? (
        <DataTable
          caption={title}
          captionHidden
          density="compact"
          columns={ANSWER_COLUMNS}
          rows={counts.groups}
          rowKey={(row) => row.answer}
          empty={null}
        />
      ) : null}
    </Stack>
  );
}

// The counts for the people who plan the meeting: how many of each fee and add-on were ordered (the venue and the
// caterer ask for these), and the dietary and access answers, which only the meeting's chair may read.
export function RegistrationNeeds({ needs }: { needs: Needs }) {
  if (needs.active === 0) return null;
  return (
    <Stack as="section" gap={3} aria-labelledby="needs-heading">
      <Title as="h2" size={4} id="needs-heading">
        What to Plan For
      </Title>
      <DataTable
        caption="Ordered"
        captionHidden
        density="compact"
        columns={[
          { key: "label", header: "Registration or Add-On", cell: (row) => row.label },
          { key: "quantity", header: "Ordered", num: true, cell: (row) => row.quantity },
        ]}
        rows={needs.ordered}
        rowKey={(row) => row.label}
        empty={null}
      />
      {needs.dietary ? (
        <Answers
          id="dietary-heading"
          title="Dietary Needs"
          counts={needs.dietary}
          active={needs.active}
        />
      ) : null}
      {needs.access ? (
        <Answers
          id="access-heading"
          title="Access Needs"
          counts={needs.access}
          active={needs.active}
        />
      ) : null}
    </Stack>
  );
}
