import { Check, TextField } from "capsomer/react/field";
import { lazy, Suspense, useState } from "react";
import { joinParts } from "~/lib/format";
import { Text } from "capsomer/react/text";
import { Stack } from "capsomer/react/stack";
import type { ComboboxOption } from "capsomer/react/combobox";
import { Panel } from "capsomer/react/panel";
import { SortableList, useRows } from "capsomer/react/sortable-list";
// Capsomer's sortable list, combobox and listbox styles, loaded with the routes that use them rather
// than on every page.
import "capsomer/sortable-list.css";
import "capsomer/combobox.css";
import "capsomer/listbox.css";

// The institution box is Capsomer's combobox, built on Base UI (about 35 KB gzip), which nothing else on
// the page needs before the page is in use: it loads in its own chunk, so the form's first load does
// not wait for it. The server renders it whole; until the chunk arrives, hydration keeps that HTML.
const ComboboxFreeText = lazy(() =>
  import("capsomer/react/combobox").then((m) => ({ default: m.ComboboxFreeText })),
);

export interface InstitutionSuggestion {
  id: string;
  name: string;
  city: string | null;
  region: string | null;
  country: string | null;
}

// The suggestions as combobox options: the label is the name and the hint is the place; the value
// carries the whole suggestion, so picking one can fill the city, region and country.
async function findInstitutions(query: string, signal: AbortSignal): Promise<ComboboxOption[]> {
  const res = await fetch(`/api/institutions?q=${encodeURIComponent(query)}`, {
    headers: { Accept: "application/json" },
    signal,
  });
  if (!res.ok) return [];
  const data = (await res.json()) as { results?: InstitutionSuggestion[] };
  return (data.results ?? []).map((i) => ({
    value: JSON.stringify(i),
    label: i.name,
    hint: [i.city, i.region].filter(Boolean).join(", ") || undefined,
  }));
}

export interface AuthorState {
  firstName: string;
  lastName: string;
  email: string;
  isPresenting: boolean;
  isCorresponding: boolean;
  affiliationOrdinals: number[];
}

export interface AffiliationState {
  institution: string;
  department: string;
  city: string;
  region: string;
  country: string;
}

export function emptyAuthor(): AuthorState {
  return {
    firstName: "",
    lastName: "",
    email: "",
    isPresenting: false,
    isCorresponding: false,
    affiliationOrdinals: [],
  };
}

// These lists have no drag handle (grip={false}); the Up and Down buttons are the way to move a row, so the
// list's help text says so instead of describing a handle that is not there.
const NO_GRIP_MESSAGES = {
  help: "Use each row's Up and Down buttons to move it.",
};

function emptyAffiliation(): AffiliationState {
  return { institution: "", department: "", city: "", region: "", country: "" };
}

/** One affiliation's boxes. The place shows as one line once an institution from the list fills it, and stays open while it is typed. */
function AffiliationFields({
  affiliation,
  index,
  update,
  pick,
}: {
  affiliation: AffiliationState;
  index: number;
  update: (patch: Partial<AffiliationState>) => void;
  pick: (suggestion: InstitutionSuggestion) => void;
}) {
  const place = joinParts([affiliation.city, affiliation.region, affiliation.country]);
  const [open, setOpen] = useState(!place);
  return (
    <Stack gap={4} role="group" aria-label={`Affiliation ${index + 1}`}>
      <Suspense
        fallback={
          <TextField
            label="Institution"
            type="text"
            value={affiliation.institution}
            onChange={(e) => update({ institution: e.target.value })}
          />
        }
      >
        <ComboboxFreeText
          id={`institution-${index}`}
          label="Institution"
          value={affiliation.institution}
          onValueChange={(name) => update({ institution: name })}
          onPick={(option) => {
            const suggestion = JSON.parse(option.value) as InstitutionSuggestion;
            pick(suggestion);
            setOpen(!(suggestion.city || suggestion.region || suggestion.country));
          }}
          search={findInstitutions}
          minSearchLength={2}
        />
      </Suspense>
      <TextField
        label="Department (optional)"
        type="text"
        value={affiliation.department}
        onChange={(e) => update({ department: e.target.value })}
      />
      <details className="member-place" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
        <summary>
          <span>Place: {place || "not set yet"}</span>
          <span className="member-place-edit">Edit</span>
        </summary>
        <div className="member-trio">
          <TextField
            label="City"
            type="text"
            value={affiliation.city}
            onChange={(e) => update({ city: e.target.value })}
          />
          <TextField
            label="State or province"
            type="text"
            value={affiliation.region}
            onChange={(e) => update({ region: e.target.value })}
          />
          <TextField
            label="Country"
            type="text"
            value={affiliation.country}
            onChange={(e) => update({ country: e.target.value })}
          />
        </div>
      </details>
    </Stack>
  );
}

export function AffiliationsFieldset({
  affiliations,
  onChange,
  updateAffiliation,
  selectInstitution,
  renumber,
  error,
}: {
  error?: string;
  affiliations: AffiliationState[];
  onChange: (next: AffiliationState[]) => void;
  updateAffiliation: (index: number, patch: Partial<AffiliationState>) => void;
  selectInstitution: (index: number, suggestion: InstitutionSuggestion) => void;
  /** The authors' ordinals follow a move or a removal: `from[i]` is the old index of the affiliation now
   *  at i, and an old index missing from it was removed. */
  renumber: (from: number[]) => void;
}) {
  const rows = useRows(affiliations, onChange);
  const oldIndex = (id: string) => rows.items.findIndex((r) => r.id === id);
  return (
    <Panel
      title={
        <>
          Affiliations <span className="cap-field-required">Required</span>
        </>
      }
      id="affiliations"
    >
      <Stack>
        <SortableList
          aria-label="Affiliations"
          layout="stack"
          className="sort-plain"
          steps="labeled"
          removeStyle="bordered"
          grip={false}
          messages={NO_GRIP_MESSAGES}
          items={rows.items}
          getId={rows.getId}
          getLabel={(row) => row.value.institution.trim() || `Affiliation ${row.index + 1}`}
          renderHead={(_, { index }) => (
            <Text as="span" size="small">
              Affiliation {index + 1}
            </Text>
          )}
          onReorder={(order) => {
            renumber(order.map(oldIndex));
            rows.onReorder(order);
          }}
          onRemove={(id) => {
            const gone = oldIndex(id);
            renumber(rows.items.map((r) => r.index).filter((i) => i !== gone));
            rows.onRemove(id);
          }}
          onAdd={() => onChange([...affiliations, emptyAffiliation()])}
          addLabel="Add Affiliation"
          empty={
            <Text size="small" tone="muted">
              No affiliations yet.
            </Text>
          }
          renderItem={({ value, index }) => (
            <AffiliationFields
              affiliation={value}
              index={index}
              update={(patch) => updateAffiliation(index, patch)}
              pick={(suggestion) => selectInstitution(index, suggestion)}
            />
          )}
        />
        <p className="cap-field-error" id="affiliations-error" hidden={!error}>
          {error}
        </p>
      </Stack>
    </Panel>
  );
}

const authorName = (a: AuthorState) => `${a.firstName} ${a.lastName}`.trim();

export function AuthorsFieldset({
  authors,
  affiliations,
  onChange,
  updateAuthor,
  toggleAffiliationForAuthor,
  error,
}: {
  error?: string;
  authors: AuthorState[];
  affiliations: AffiliationState[];
  onChange: (next: AuthorState[]) => void;
  updateAuthor: (index: number, patch: Partial<AuthorState>) => void;
  toggleAffiliationForAuthor: (index: number, ordinal: number) => void;
}) {
  const rows = useRows(authors, onChange);
  return (
    <Panel title="Authors" id="authors">
      <Stack>
        <SortableList
          aria-label="Authors"
          layout="stack"
          className="sort-card"
          steps="labeled"
          removeStyle="bordered"
          grip={false}
          messages={NO_GRIP_MESSAGES}
          items={rows.items}
          getId={rows.getId}
          getLabel={(row) => authorName(row.value) || `Author ${row.index + 1}`}
          renderHead={(_, { index }) => (
            <Text as="span" size="small">
              Author {index + 1}
            </Text>
          )}
          onReorder={rows.onReorder}
          onRemove={rows.onRemove}
          onAdd={() => onChange([...authors, emptyAuthor()])}
          addLabel="Add Author"
          renderItem={({ value: author, index }) => (
            <Stack gap={4} role="group" aria-label={`Author ${index + 1}`}>
              <div className="member-trio">
                <TextField
                  label="First Name"
                  type="text"
                  value={author.firstName}
                  autoComplete="off"
                  onChange={(e) => updateAuthor(index, { firstName: e.target.value })}
                />
                <TextField
                  label="Last Name"
                  type="text"
                  value={author.lastName}
                  autoComplete="off"
                  onChange={(e) => updateAuthor(index, { lastName: e.target.value })}
                />
                <TextField
                  label="Email"
                  type="email"
                  value={author.email}
                  autoComplete="off"
                  onChange={(e) => updateAuthor(index, { email: e.target.value })}
                />
              </div>
              <div className="member-checks">
                <Check
                  checked={author.isPresenting}
                  onChange={(e) => updateAuthor(index, { isPresenting: e.target.checked })}
                  label="Presenting author"
                />
                <Check
                  checked={author.isCorresponding}
                  onChange={(e) => updateAuthor(index, { isCorresponding: e.target.checked })}
                  label="Corresponding author"
                />
              </div>
              {affiliations.length > 0 ? (
                <fieldset className="member-checks member-checks--stack">
                  <legend>
                    <Text as="span" size="small" weight="strong">
                      Belongs to
                    </Text>
                  </legend>
                  {affiliations.map((aff, affIndex) => {
                    const ordinal = affIndex + 1;
                    return (
                      <Check
                        key={affIndex}
                        checked={author.affiliationOrdinals.includes(ordinal)}
                        onChange={() => toggleAffiliationForAuthor(index, ordinal)}
                        label={`${ordinal}. ${aff.institution.trim() || "Institution not named yet"}`}
                      />
                    );
                  })}
                </fieldset>
              ) : null}
            </Stack>
          )}
        />
        <p className="cap-field-error" id="authors-error" hidden={!error}>
          {error}
        </p>
      </Stack>
    </Panel>
  );
}
