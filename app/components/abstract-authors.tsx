import { lazy, Suspense } from "react";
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
    <Panel title="Affiliations" id="affiliations">
      <Stack>
        <Text size="small" tone="muted">
          Add each institution once, then mark below which authors belong to it. Start typing to
          pick a known institution.
        </Text>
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
          addLabel="Add affiliation"
          empty={
            <Text size="small" tone="muted">
              No affiliations yet. Add the institution of each author.
            </Text>
          }
          renderItem={({ value: affiliation, index }) => {
            const place = [affiliation.city, affiliation.region, affiliation.country]
              .map((part) => part.trim())
              .filter(Boolean)
              .join(", ");
            return (
              <Stack gap={4} role="group" aria-label={`Affiliation ${index + 1}`}>
                <Suspense
                  fallback={
                    <Stack as="label" gap={2}>
                      <span className="cap-field-label">Institution</span>
                      <input
                        type="text"
                        value={affiliation.institution}
                        onChange={(e) => updateAffiliation(index, { institution: e.target.value })}
                        className="cap-input"
                      />
                    </Stack>
                  }
                >
                  <ComboboxFreeText
                    id={`institution-${index}`}
                    label="Institution"
                    value={affiliation.institution}
                    onValueChange={(name) => updateAffiliation(index, { institution: name })}
                    onPick={(option) =>
                      selectInstitution(index, JSON.parse(option.value) as InstitutionSuggestion)
                    }
                    search={findInstitutions}
                    minSearchLength={2}
                  />
                </Suspense>
                <Stack as="label" gap={2}>
                  <span className="cap-field-label">Department (optional)</span>
                  <input
                    type="text"
                    value={affiliation.department}
                    onChange={(e) => updateAffiliation(index, { department: e.target.value })}
                    className="cap-input"
                  />
                </Stack>
                {/* A picked institution fills the place; it shows as one line until the author opens it. */}
                <details className="member-place" open={!place}>
                  <summary>
                    <span>Place: {place || "not set yet"}</span>
                    <span className="member-place-edit">Edit</span>
                  </summary>
                  <div className="member-trio">
                    <Stack as="label" gap={2}>
                      <span className="cap-field-label">City</span>
                      <input
                        type="text"
                        value={affiliation.city}
                        onChange={(e) => updateAffiliation(index, { city: e.target.value })}
                        className="cap-input"
                      />
                    </Stack>
                    <Stack as="label" gap={2}>
                      <span className="cap-field-label">State or province</span>
                      <input
                        type="text"
                        value={affiliation.region}
                        onChange={(e) => updateAffiliation(index, { region: e.target.value })}
                        className="cap-input"
                      />
                    </Stack>
                    <Stack as="label" gap={2}>
                      <span className="cap-field-label">Country</span>
                      <input
                        type="text"
                        value={affiliation.country}
                        onChange={(e) => updateAffiliation(index, { country: e.target.value })}
                        className="cap-input"
                      />
                    </Stack>
                  </div>
                </details>
              </Stack>
            );
          }}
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
        <Text size="small" tone="muted">
          List every author in the order they should appear. Mark who will present, and who we
          should write to about this abstract.
        </Text>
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
          addLabel="Add author"
          renderItem={({ value: author, index }) => (
            <Stack gap={4} role="group" aria-label={`Author ${index + 1}`}>
              <div className="member-trio">
                <Stack as="label" gap={2}>
                  <span className="cap-field-label">First name</span>
                  <input
                    type="text"
                    value={author.firstName}
                    autoComplete="off"
                    onChange={(e) => updateAuthor(index, { firstName: e.target.value })}
                    className="cap-input"
                  />
                </Stack>
                <Stack as="label" gap={2}>
                  <span className="cap-field-label">Last name</span>
                  <input
                    type="text"
                    value={author.lastName}
                    autoComplete="off"
                    onChange={(e) => updateAuthor(index, { lastName: e.target.value })}
                    className="cap-input"
                  />
                </Stack>
                <Stack as="label" gap={2}>
                  <span className="cap-field-label">Email</span>
                  <input
                    type="email"
                    value={author.email}
                    autoComplete="off"
                    onChange={(e) => updateAuthor(index, { email: e.target.value })}
                    className="cap-input"
                  />
                </Stack>
              </div>
              <div className="member-checks">
                <label className="cap-check">
                  <input
                    type="checkbox"
                    checked={author.isPresenting}
                    onChange={(e) => updateAuthor(index, { isPresenting: e.target.checked })}
                  />
                  Presenting author
                </label>
                <label className="cap-check">
                  <input
                    type="checkbox"
                    checked={author.isCorresponding}
                    onChange={(e) => updateAuthor(index, { isCorresponding: e.target.checked })}
                  />
                  Corresponding author
                </label>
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
                      <label key={affIndex} className="cap-check">
                        <input
                          type="checkbox"
                          checked={author.affiliationOrdinals.includes(ordinal)}
                          onChange={() => toggleAffiliationForAuthor(index, ordinal)}
                        />
                        {ordinal}. {aff.institution.trim() || "Institution not named yet"}
                      </label>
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
