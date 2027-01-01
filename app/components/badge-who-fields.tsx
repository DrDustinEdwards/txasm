import { MEETING_ZONE_NAME } from "~/lib/format";
import { useState } from "react";
import { Check, TextField } from "capsomer/react/field";
import { Stack } from "capsomer/react/stack";
import { Text } from "capsomer/react/text";
import { WHO, WHO_LABELS, displayName, type BadgeRow, type Who } from "~/lib/badge-select";

export interface TypeOption {
  id: string;
  label: string;
  count: number;
}

/** Who to print for: the five choices, and under the chosen one what it needs (people to tick, types, a date). */
export function WhoFields({
  rows,
  types,
  who,
  onWho,
  ids,
  onIds,
  typeIds,
  onTypeIds,
  since,
  onSince,
}: {
  rows: BadgeRow[];
  types: TypeOption[];
  who: Who;
  onWho: (who: Who) => void;
  ids: string[];
  onIds: (ids: string[]) => void;
  typeIds: string[];
  onTypeIds: (ids: string[]) => void;
  since: string;
  onSince: (day: string) => void;
}) {
  const [find, setFind] = useState("");
  const term = find.trim().toLowerCase();
  const shown = term
    ? rows.filter((row) =>
        `${displayName(row)} ${row.firstName} ${row.lastName} ${row.institution ?? ""}`
          .toLowerCase()
          .includes(term),
      )
    : rows;
  const toggle = (list: string[], id: string, on: boolean) =>
    on ? [...new Set([...list, id])] : list.filter((known) => known !== id);

  return (
    <Stack gap={3}>
      <fieldset className="cap-fieldset">
        <legend className="cap-sr-only">Who to Print</legend>
        <Stack gap={2}>
          {WHO.map((option) => (
            <Check
              key={option}
              type="radio"
              name="who"
              value={option}
              label={WHO_LABELS[option]}
              checked={who === option}
              onChange={() => onWho(option)}
            />
          ))}
        </Stack>
      </fieldset>

      {who === "unprinted" ? (
        <Text size="small" tone="muted">
          Skips everyone whose badge was in an earlier download. To print one again, choose Chosen
          People.
        </Text>
      ) : null}

      {who === "since" ? (
        <TextField
          id="since"
          name="since"
          type="date"
          label="Registered On or After"
          help={`The start of that day, ${MEETING_ZONE_NAME}.`}
          value={since}
          onChange={(event) => onSince(event.target.value)}
        />
      ) : null}

      {who === "types" ? (
        <fieldset className="cap-fieldset">
          <legend className="cap-label">Registration Types</legend>
          <Stack gap={2}>
            {types.map((type) => (
              <Check
                key={type.id}
                name="typeIds"
                value={type.id}
                label={`${type.label} (${type.count})`}
                checked={typeIds.includes(type.id)}
                onChange={(event) => onTypeIds(toggle(typeIds, type.id, event.target.checked))}
              />
            ))}
          </Stack>
        </fieldset>
      ) : null}

      {who === "people" ? (
        <Stack gap={2}>
          <TextField
            id="badge-find"
            type="search"
            label="Find a Person"
            value={find}
            onChange={(event) => setFind(event.target.value)}
          />
          <div className="cap-cluster">
            <button
              type="button"
              className="cap-btn"
              data-size="sm"
              onClick={() => onIds([...new Set([...ids, ...shown.map((row) => row.id)])])}
            >
              Choose Everyone Shown
            </button>
            <button type="button" className="cap-btn" data-size="sm" onClick={() => onIds([])}>
              Clear Choices
            </button>
          </div>
          <div className="badge-people" role="group" aria-label="People">
            <Stack gap={2}>
              {shown.length === 0 ? <Text tone="muted">No one matches.</Text> : null}
              {shown.map((row) => (
                <Check
                  key={row.id}
                  name="ids"
                  value={row.id}
                  label={`${displayName(row)}${row.institution ? `, ${row.institution}` : ""}${row.printedAt ? " (printed)" : ""}`}
                  checked={ids.includes(row.id)}
                  onChange={(event) => onIds(toggle(ids, row.id, event.target.checked))}
                />
              ))}
            </Stack>
          </div>
          {/* People the search hides stay chosen: they are posted too. */}
          {ids
            .filter((id) => !shown.some((row) => row.id === id))
            .map((id) => (
              <input key={id} type="hidden" name="ids" value={id} />
            ))}
        </Stack>
      ) : null}
    </Stack>
  );
}
