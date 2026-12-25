import { WithSubject } from "~/components/hidden-subject";
import { Text } from "capsomer/react/text";
import { Stack } from "capsomer/react/stack";
import { MEETING_ZONE, MEETING_ZONE_NAME } from "~/lib/format";
import { clockOf } from "~/lib/session-clock";
import { Form, useNavigation, useSubmit } from "react-router";
import { Disclosure } from "capsomer/react/disclosure";
import { Panel } from "capsomer/react/panel";
import { SortableList } from "capsomer/react/sortable-list";
import "capsomer/sortable-list.css";
import type { ProgramAbstractOption, ProgramSessionResolved } from "~/lib/data-access";
import { Field, TextField } from "capsomer/react/field";
import { NativeSelect } from "capsomer/react/select-native";
import { richTextPlain } from "capsomer/behavior/rich-text-field";
import { Pill } from "capsomer/react/status";
import { formatDate } from "capsomer/behavior/time";

// Times are Central, as the program page, the program book, and the time fields here are.
const clock = (at: Date) => formatDate(new Date(at), { style: "time", zone: MEETING_ZONE }) ?? "";
import { programKindLabel, speakerRoleLabel } from "~/lib/vocab";
import { ProgramItemTitle } from "~/components/program-item-title";
import { KindSelect, type SpeakerOption } from "./shared";

type Item = ProgramSessionResolved["items"][number];

const itemLabel = (item: Item) =>
  item.abstractId
    ? [item.abstractCode, richTextPlain(item.abstractTitle ?? "Abstract")].filter(Boolean).join(" ")
    : item.speakerId
      ? (item.speakerName ?? "Invited speaker")
      : (item.customTitle ?? programKindLabel(item.kind));

export function SessionItems({
  session,
  busy,
}: {
  session: ProgramSessionResolved;
  busy: boolean;
}) {
  const submit = useSubmit();
  const pending = useNavigation().formData;
  // A reorder is shown at once and saved behind it, so the list stays usable (and the pressed control keeps
  // focus) while it saves; any other save under way disables it.
  const listBusy = busy && pending?.get("intent") !== "item-reorder";
  let items: Item[] = session.items;
  if (pending?.get("sessionId") === session.id && pending.get("intent") === "item-reorder") {
    const order = pending.getAll("order").map(String);
    const byId = new Map(items.map((i) => [i.id, i]));
    items = order.flatMap((id) => byId.get(id) ?? []);
  } else if (pending?.get("intent") === "item-delete") {
    items = items.filter((i) => i.id !== pending.get("itemId"));
  }
  const post = (fields: [string, string][]) => {
    const body = new FormData();
    for (const [k, v] of fields) body.append(k, v);
    void submit(body, { method: "post", preventScrollReset: true });
  };
  return (
    <SortableList
      aria-label={`Items in ${session.title}`}
      className="sort-rows"
      steps="labeled"
      grip={false}
      items={items}
      getId={(item) => item.id}
      getLabel={itemLabel}
      busy={listBusy}
      empty={<p className="cap-meta">No items in this session yet. Add one below.</p>}
      onReorder={(order) =>
        post([
          ["intent", "item-reorder"],
          ["sessionId", session.id],
          ...order.map((id): [string, string] => ["order", id]),
        ])
      }
      onRemove={(id) =>
        post([
          ["intent", "item-delete"],
          ["itemId", id],
        ])
      }
      renderItem={(item) => <ItemBody item={item} />}
      renderFoot={(item) => <ItemEdit item={item} busy={busy} />}
    />
  );
}

function ItemBody({ item }: { item: Item }) {
  return (
    <div className="item-body">
      <span className="cap-cluster">
        {item.startsAt ? <strong className="tabular">{clock(item.startsAt)}</strong> : null}
        <Pill variant="secondary">{programKindLabel(item.kind)}</Pill>
        {item.hidden ? <Pill tone="warn">Not Accepted, Hidden from the Public</Pill> : null}
      </span>
      <ProgramItemTitle item={item} />
      {item.note ? <p className="cap-meta">{item.note}</p> : null}
    </div>
  );
}

function ItemEdit({ item, busy }: { item: Item; busy: boolean }) {
  const isCustom = item.abstractId === null && item.speakerId === null;
  return (
    <Disclosure
      summary={<WithSubject label="Edit Item" subject={itemLabel(item)} />}
      variant="inline"
      size="sm"
    >
      <Form method="post" className="cap-grid" data-cols="2">
        <input type="hidden" name="intent" value="item-update" />
        <input type="hidden" name="itemId" value={item.id} />
        <KindSelect id={`itemkind-${item.id}`} defaultValue={item.kind} />
        <TextField
          id={`itemtime-${item.id}`}
          name="time"
          label={`Time (${MEETING_ZONE_NAME})`}
          type="time"
          defaultValue={clockOf(item.startsAt)}
        />
        {isCustom ? (
          <div className="span-2">
            <TextField
              id={`itemtitle-${item.id}`}
              label="Title"
              name="customTitle"
              type="text"
              required
              defaultValue={item.customTitle ?? ""}
            />
          </div>
        ) : null}
        <div className="span-2">
          <TextField
            id={`itemnote-${item.id}`}
            label="Note"
            name="note"
            type="text"
            defaultValue={item.note ?? ""}
          />
        </div>
        <div className="span-2">
          <button type="submit" disabled={busy} className="cap-btn" data-size="sm">
            Save Item
          </button>
        </div>
      </Form>
    </Disclosure>
  );
}

export function AddItemForms({
  session,
  unplaced,
  speakers,
  busy,
}: {
  session: ProgramSessionResolved;
  unplaced: ProgramAbstractOption[];
  speakers: SpeakerOption[];
  busy: boolean;
}) {
  return (
    <Stack gap={4}>
      <Panel size="sm">
        <Stack as={Form} method="post" gap={3}>
          <input type="hidden" name="intent" value="item-add-abstract" />
          <input type="hidden" name="sessionId" value={session.id} />
          {unplaced.length === 0 ? (
            <Text as="p" size="small" tone="muted">
              No unplaced accepted abstracts.
            </Text>
          ) : (
            <>
              <Field label="Add an Accepted Abstract" id={`add-abstract-${session.id}`}>
                <NativeSelect
                  // Keyed on the list: after an add the options change, and a select that kept its old position
                  // would quietly point at the next abstract.
                  key={unplaced.map((option) => option.abstractId).join(",")}
                  id={`add-abstract-${session.id}`}
                  name="abstractId"
                  defaultValue=""
                  options={[
                    { value: "", label: "Choose an Abstract", disabled: true },
                    ...unplaced.map((option) => ({
                      value: option.abstractId,
                      label: `${option.code ? `${option.code} ` : ""}${richTextPlain(option.title)}${option.presentingAuthorName ? ` (${option.presentingAuthorName})` : ""}${option.format ? `, ${option.format}` : ""}`,
                    })),
                  ]}
                />
              </Field>
              <button type="submit" disabled={busy} className="cap-btn" data-size="sm">
                Add Abstract
              </button>
            </>
          )}
        </Stack>
      </Panel>

      <Panel size="sm">
        <Stack as={Form} method="post" gap={3}>
          <input type="hidden" name="intent" value="item-add-speaker" />
          <input type="hidden" name="sessionId" value={session.id} />
          {speakers.length === 0 ? (
            <Text as="p" size="small" tone="muted">
              No invited speakers yet.
            </Text>
          ) : (
            <>
              <Field label="Add an Invited Speaker" id={`add-speaker-${session.id}`}>
                <NativeSelect
                  key={speakers.map((speaker) => speaker.id).join(",")}
                  id={`add-speaker-${session.id}`}
                  name="speakerId"
                  defaultValue=""
                  options={[
                    { value: "", label: "Choose a Speaker", disabled: true },
                    ...speakers.map((speaker) => ({
                      value: speaker.id,
                      label: `${speaker.name}${speaker.role ? ` (${speakerRoleLabel(speaker.role)})` : ""}`,
                    })),
                  ]}
                />
              </Field>
              <KindSelect id={`add-speaker-kind-${session.id}`} defaultValue="keynote" />
              <button type="submit" disabled={busy} className="cap-btn" data-size="sm">
                Add Speaker
              </button>
            </>
          )}
        </Stack>
      </Panel>

      <Panel size="sm">
        <Stack as={Form} method="post" gap={3}>
          <input type="hidden" name="intent" value="item-add-custom" />
          <input type="hidden" name="sessionId" value={session.id} />
          <TextField
            id={`custom-title-${session.id}`}
            label="Add a Custom Item"
            name="customTitle"
            type="text"
            required
            help="A break, lunch, or poster session, for example."
          />
          <KindSelect id={`custom-kind-${session.id}`} defaultValue="other" />
          <input
            name="note"
            type="text"
            aria-label="Note for the Custom Item (Optional)"
            className="cap-input"
          />
          <button type="submit" disabled={busy} className="cap-btn" data-size="sm">
            Add Item
          </button>
        </Stack>
      </Panel>
    </Stack>
  );
}
