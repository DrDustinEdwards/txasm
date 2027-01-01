import { Empty } from "capsomer/react/empty";
import { routerRenderLink } from "capsomer/react/link";
import { TabLink, TabsNav } from "capsomer/react/tabs";
import "capsomer/tabs.css";
import { Stack } from "capsomer/react/stack";
import { Pill } from "capsomer/react/status";
import { Text, Title } from "capsomer/react/text";
import { RichText } from "capsomer/react/trusted-html";
import { TextField } from "capsomer/react/field";
import { NativeSelect } from "capsomer/react/select-native";
import { AdminAction } from "~/components/admin-action";
import { ConfirmForm } from "~/components/confirm-form";
import { IntentForm } from "~/components/intent-form";
import { AdminList, type AdminListColumn, type AdminListView } from "~/components/admin-list";
import { EditToggle } from "~/components/row-edit";
import { PLAIN_SPEC, plainView } from "capsomer/behavior/admin-list";
import { joinMeta } from "~/lib/format";
import { competitionGroupTitle } from "~/lib/competition-group";
import { MIN_JUDGES } from "~/lib/data-access/judging-model";
import { specFor, type Entry, type Judge } from "~/lib/judging-list";

const TABS = [
  { id: "judging", label: "Judges and Scores", path: "" },
  { id: "rubric", label: "Rubric", path: "/rubric" },
  { id: "results", label: "Results", path: "/results" },
] as const;

/** The tabs between the three pages of a meeting's judging, under the one heading they share. */
export function JudgingTabs({
  editionId,
  tab,
}: {
  editionId: string;
  tab: (typeof TABS)[number]["id"];
}) {
  return (
    <TabsNav aria-label="Judging pages" variant="line" renderLink={routerRenderLink}>
      {TABS.map((t) => (
        <TabLink
          key={t.id}
          href={`/admin/editions/${editionId}/judging${t.path}`}
          current={t.id === tab}
        >
          {t.label}
        </TabLink>
      ))}
    </TabsNav>
  );
}

interface OpenRows {
  open: ReadonlySet<string>;
  toggle: (id: string) => void;
}

/** The competition's presentations: searchable and filterable, each row opening the judges it has and the free ones to add. */
export function PresentationsList({
  base,
  groups,
  list,
  closed,
  rows,
}: {
  base: string;
  groups: readonly { value: string; label: string }[];
  list: AdminListView<Entry>;
  closed: boolean;
  rows: OpenRows;
}) {
  const { open, toggle } = rows;
  const entryColumns: AdminListColumn<Entry>[] = [
    {
      key: "title",
      header: "Presentation",
      sortable: true,
      cell: (entry) => (
        <>
          <span className="clamp-2">
            {entry.code ? `${entry.code} ` : ""}
            <RichText as="span" html={entry.title} fallback="Untitled" />
          </span>
          <span className="sub">{joinMeta([entry.presenter, ...entry.institutions])}</span>
        </>
      ),
    },
    {
      key: "group",
      header: "Group",
      sortable: true,
      drop: 1,
      cell: (entry) => competitionGroupTitle(entry.level, entry.format),
    },
    {
      key: "judges",
      header: "Judges",
      sortable: true,
      drop: 2,
      phone: "key",
      cell: (entry) =>
        entry.judges.length === 0
          ? "None"
          : entry.judges
              .map((judge) => `${judge.name}${judge.scored ? " (scored)" : ""}`)
              .join(", "),
    },
    {
      key: "status",
      header: "Status",
      phone: "status",
      // One pill, so a phone keeps room for the title: a conflict is the one to act on first.
      cell: (entry) =>
        entry.judges.some((judge) => judge.conflict) ? (
          <Pill tone="warn">Judge Conflict</Pill>
        ) : entry.seats < MIN_JUDGES ? (
          <Pill tone="warn">Fewer Than {MIN_JUDGES}</Pill>
        ) : null,
    },
  ];
  return (
    <Stack as="section" gap={3} aria-labelledby="entries-heading">
      <Title as="h2" size={4} id="entries-heading">
        Presentations
      </Title>
      <AdminList
        base={`${base}/judging`}
        spec={specFor(groups)}
        view={list}
        columns={entryColumns}
        caption="Presentations in the competition"
        noun="presentations"
        searchLabel="Search by Code, Title, or Presenter"
        rowName={(entry) => entry.code ?? entry.presenter}
        rowAction={(entry) => (
          <EditToggle
            open={open.has(entry.id)}
            onToggle={() => toggle(entry.id)}
            label="Edit Judges"
            subject={`for ${entry.code ?? entry.presenter}`}
          />
        )}
        rowDetail={(entry) =>
          open.has(entry.id) ? (
            <Stack gap={3}>
              {entry.judges.length > 0 ? (
                <ul className="cap-cluster" aria-label="Judges assigned">
                  {entry.judges.map((judge) => (
                    <li key={judge.assignmentId} className="cap-cluster" data-gap="1">
                      <Pill tone={judge.scored ? "ok" : "muted"}>
                        {judge.name}
                        {judge.scored ? ", Scored" : ""}
                      </Pill>
                      {judge.conflict ? <Pill tone="warn">Conflict: {judge.conflict}</Pill> : null}
                      <ConfirmForm
                        intent="unassign"
                        fields={{ assignmentId: judge.assignmentId }}
                        label={`Remove ${judge.name}`}
                        confirm={{
                          title: `Remove ${judge.name} from this presentation?`,
                          ...(judge.scored
                            ? { lead: "The scores this judge gave it are deleted." }
                            : {}),
                          action: "Remove Judge",
                        }}
                      >
                        Remove
                      </ConfirmForm>
                    </li>
                  ))}
                </ul>
              ) : null}
              {entry.steppedAside.map((judge) => (
                <Text size="small" tone="muted" key={judge.name}>
                  {judge.name} declared a conflict{judge.note ? `: ${judge.note}` : ""}
                </Text>
              ))}
              {entry.free.length === 0 ? (
                <Text as="span" size="small" tone="muted">
                  No other judge is free of a conflict.
                </Text>
              ) : (
                <IntentForm
                  intent="assign"
                  fields={{ abstractId: entry.id }}
                  submit="Add Judge"
                  size="sm"
                  disabled={closed}
                  inline
                >
                  <NativeSelect
                    name="judgeId"
                    defaultValue=""
                    aria-label={`Judge for ${entry.code ?? entry.presenter}`}
                    size="sm"
                    options={[
                      { value: "", label: "Choose a Judge", disabled: true },
                      ...entry.free.map((judge) => ({
                        value: judge.userId,
                        label: judge.name,
                      })),
                    ]}
                  />
                </IntentForm>
              )}
            </Stack>
          ) : null
        }
        empty={<Empty kind="nothing-yet" title="No presentations in the competition yet." />}
      />
    </Stack>
  );
}

/** The judges for the meeting, each row opening the institution the chair types for them. */
export function JudgesList({
  base,
  judges,
  rows,
}: {
  base: string;
  judges: Judge[];
  rows: OpenRows;
}) {
  const { open, toggle } = rows;
  const judgeColumns: AdminListColumn<Judge>[] = [
    {
      key: "name",
      header: "Judge",
      cell: (judge) => (
        <>
          {judge.name || judge.email}
          {judge.name ? <span className="sub">{judge.email}</span> : null}
        </>
      ),
    },
    {
      key: "institution",
      header: "Institution",
      drop: 1,
      cell: (judge) => judge.institution || "Not set",
    },
    {
      key: "scored",
      header: "Scoring",
      phone: "status",
      cell: (judge) => (
        <Pill
          tone={judge.assigned === 0 ? "muted" : judge.scored === judge.assigned ? "ok" : "info"}
        >
          {judge.assigned === 0
            ? "Nothing Assigned"
            : `${judge.scored} of ${judge.assigned} Scored`}
        </Pill>
      ),
    },
  ];
  return (
    <Stack as="section" gap={3} aria-labelledby="judges-heading">
      <Title as="h2" size={4} id="judges-heading">
        Judges
      </Title>
      <AdminList
        base={`${base}/judging`}
        spec={PLAIN_SPEC}
        view={plainView(judges)}
        columns={judgeColumns}
        caption="Judges"
        noun="judges"
        searchLabel="Search Judges"
        rowName={(judge) => judge.name || judge.email}
        rowAction={(judge) => (
          <EditToggle
            open={open.has(judge.id)}
            onToggle={() => toggle(judge.id)}
            label="Edit Institution"
            subject={`of ${judge.name || judge.email}`}
          />
        )}
        rowDetail={(judge) =>
          open.has(judge.id) ? (
            <IntentForm
              intent="institution"
              fields={{ userId: judge.userId }}
              submit="Save Institution"
              size="sm"
              inline
            >
              <TextField
                id={`inst-${judge.userId}`}
                name="institution"
                label="Institution"
                help="Used to keep a judge from scoring work from their own institution."
                defaultValue={judge.institution}
              />
            </IntentForm>
          ) : null
        }
        empty={
          <Empty
            kind="nothing-yet"
            title="No judges yet."
            action={
              <AdminAction to={`${base}/roles`} button>
                Add Judges
              </AdminAction>
            }
          />
        }
      />
    </Stack>
  );
}
