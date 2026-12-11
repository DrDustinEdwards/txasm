import { Form, useNavigate, useNavigation } from "react-router";
import { routerRenderLink } from "capsomer/react/link";
import {
  AdminList as CapsomerAdminList,
  type AdminListLabels,
  type AdminListProps,
} from "capsomer/react/admin-list";
import { titleCase } from "@drdustinedwards/site-helpers/text";
import "capsomer/admin-list.css";
import "capsomer/table.css";
import "capsomer/filter-bar.css";
import "capsomer/pagination.css";
import "capsomer/bulk-bar.css";
import "capsomer/field.css";
import "capsomer/select.css";
import "capsomer/empty.css";
import "~/styles/admin-lists.css";

export type { AdminListColumn, AdminListView } from "capsomer/react/admin-list";

/** A plural noun as one thing: "categories" is "category", "people" is "person", "addresses" is "address". */
function singular(nouns: string): string {
  return nouns
    .replace(/people$/, "person")
    .replace(/ies$/, "y")
    .replace(/sses$/, "ss")
    .replace(/s$/, "");
}

// The words every list shows, in txasm's Title Case for labels and buttons (sentence case stays for messages): the
// search box and the names a screen reader hears are set per list below.
const LABELS: Partial<AdminListLabels> = {
  clearFilters: "Clear Filters",
  find: (nouns) => `Find ${titleCase(nouns)}`,
  selectPage: (noun) => `Select Every ${titleCase(noun)} on This Page`,
  bulk: (nouns) => `Actions for the Selected ${titleCase(nouns)}`,
  // BulkBar's own words: the buttons and the result labels are Title Case; "Nothing selected" is a message.
  bulkBar: {
    selectAll: (total) => `Select All ${total} in View`,
    clearSelection: "Clear Selection",
    dismissResults: "Dismiss Results",
    done: "Done",
    notDone: "Not Done",
  },
};

type TxasmListProps<T extends { id: string }> = Omit<
  AdminListProps<T>,
  "nouns" | "noun" | "labels" | "renderLink" | "Form" | "onNavigate" | "pending" | "sending"
> & {
  /** Plural, lower case: "registrations". */
  noun: string;
  /** The search box's label and placeholder, in Title Case: "Search Registrations". */
  searchLabel: string;
};

/**
 * Capsomer's AdminList with what txasm gives every list, so each page passes only its own columns: React Router's
 * links and Form, the address written as you type (replacing the history entry), the loading and sending states from
 * the navigation, and txasm's Title Case words.
 */
export function AdminList<T extends { id: string }>({
  noun,
  searchLabel,
  bulk,
  base,
  ...rest
}: TxasmListProps<T>) {
  const navigation = useNavigation();
  const navigate = useNavigate();
  return (
    <CapsomerAdminList
      {...rest}
      base={base}
      nouns={noun}
      noun={singular(noun)}
      labels={{ ...LABELS, search: searchLabel }}
      renderLink={routerRenderLink}
      Form={Form}
      onNavigate={(href) => void navigate(href, { replace: true, preventScrollReset: true })}
      pending={navigation.state === "loading" && navigation.location?.pathname === base}
      sending={
        navigation.state === "submitting" && navigation.formData?.has(bulk?.idField ?? "ids")
      }
      bulk={bulk ? { ...bulk, Form } : undefined}
    />
  );
}
