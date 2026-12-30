import { Text, Title } from "capsomer/react/text";
import { useState } from "react";
import { Panel } from "capsomer/react/panel";
import { Banner } from "capsomer/react/banner";
import { useFetcher } from "react-router";
import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { SortableBoard } from "capsomer/react/sortable-list";
// Capsomer's sortable list styles, loaded with the routes that use it rather than on every page.
import "capsomer/sortable-list.css";
import { AdminPage } from "~/components/admin-page";
import type { Route } from "./+types/admin.editions.$editionId.book";
import { pageTitle } from "~/lib/site-meta";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { requireChair, requireChairEdition } from "~/lib/auth.server";
import {
  ValidationError,
  getDataAccess,
  type BookArrangementInput,
  type BookSectionView,
  type BookView,
} from "~/lib/data-access";
import { type BookPdfOutcome, makeBookPdf } from "~/lib/book-pdf.server";
import { DATE_TIME, joinMeta } from "~/lib/format";
import { pdfMadeWords } from "~/lib/pdf-words";
import { formatDate } from "capsomer/behavior/time";
import { richTextPlain } from "capsomer/behavior/rich-text-field";
import { readForm } from "@dustinedwards/site-runtime/body";
import { formError, FORM_LIMIT } from "~/lib/form.server";
import { Check } from "capsomer/react/field";
import { ConfirmForm, RowAction } from "~/components/confirm-form";
import { IntentForm } from "~/components/intent-form";
import { GeneratedFile } from "capsomer/react/generated-file";
import { Pill, Status } from "capsomer/react/status";
import { Empty } from "capsomer/react/empty";
import { ButtonLink } from "capsomer/react/link";
import "~/styles/admin-pages.css";
import { RichText } from "capsomer/react/trusted-html";
import generatedFile from "~/styles/generated-file.css?url";

export const links: Route.LinksFunction = () => [{ rel: "stylesheet", href: generatedFile }];

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Abstract Book"));
}

export async function loader({ request, params }: Route.LoaderArgs) {
  const { actor, da, edition } = await requireChairEdition(request, params.editionId);
  const book = await da.books.get(actor, params.editionId);
  const pdf = await da.documents.getGeneratedForEdition(actor, params.editionId, "abstract_book");
  return { edition, book, pdf };
}

function parseArrangement(text: string): BookArrangementInput {
  try {
    const parsed = JSON.parse(text);
    const sections: unknown = parsed?.sections;
    if (
      Array.isArray(sections) &&
      sections.every((s) => typeof s?.sectionId === "string" && Array.isArray(s.entryIds))
    ) {
      return parsed;
    }
  } catch {
    // Not JSON: the same refusal as a wrong shape.
  }
  throw new ValidationError("Could not read the arrangement. Try again.");
}

const PDF_OUTCOME: Record<BookPdfOutcome, string> = {
  ready: "The PDF is ready.",
  "kept-previous":
    "The new PDF could not be made, so the earlier one is still the one people can download.",
  pending: "The PDF could not be made yet. Generate it below in a few minutes.",
};

// Generate, arrange, and publish are the builder. publish also makes the book's PDF (best-effort, gated on Browser
// Rendering), pdf-make makes it again, and pdf-publish flips it to public in the archive.
export async function action({ request, context, params }: Route.ActionArgs) {
  const { actor } = await requireChair(request, params.editionId);
  const { env } = context.get(cloudflareContext);
  const da = getDataAccess(env);
  const editionId = params.editionId;
  const { origin } = new URL(request.url);
  const form = await readForm(request, FORM_LIMIT);
  const intent = String(form.get("intent") ?? "");

  try {
    if (intent === "generate") {
      const book = await da.books.generate(actor, editionId);
      return { ok: "Draft book generated from the accepted abstracts.", book };
    }
    if (intent === "reorder") {
      const arrangement = parseArrangement(String(form.get("arrangement") ?? ""));
      const book = await da.books.reorder(actor, editionId, arrangement);
      return { book };
    }
    if (intent === "setIncluded") {
      const entryId = String(form.get("entryId") ?? "");
      const included = String(form.get("included") ?? "") === "true";
      const book = await da.books.setIncluded(actor, editionId, entryId, included);
      return { book };
    }
    if (intent === "publish") {
      await da.books.publish(actor, editionId);
      const outcome = await makeBookPdf(env, da, actor, editionId, origin);
      const book = await da.books.get(actor, editionId);
      return { ok: `Book published. Codes are frozen. ${PDF_OUTCOME[outcome]}`, book };
    }
    if (intent === "pdf-make") {
      return { ok: PDF_OUTCOME[await makeBookPdf(env, da, actor, editionId, origin)] };
    }
    if (intent === "reopen") {
      const book = await da.books.reopen(actor, editionId);
      return { ok: "Reopened for editing.", book };
    }
    if (intent === "pdf-publish") {
      await da.documents.publish(actor, String(form.get("documentId") ?? ""), editionId);
      return { ok: "The abstract book PDF is published." };
    }
    return { error: "Unknown action." };
  } catch (error) {
    return formError(error);
  }
}

function arrangementFrom(sections: BookSectionView[]): BookArrangementInput {
  return {
    sections: sections.map((s) => ({
      sectionId: s.sectionId,
      entryIds: s.entries.map((e) => e.entryId),
    })),
  };
}

export default function AbstractBookBuilder({ loaderData }: Route.ComponentProps) {
  const { edition, pdf } = loaderData;
  const fetcher = useFetcher<typeof action>();
  const status = useActionStatus(fetcher.data);
  const [book, setBook] = useState<BookView | null>(loaderData.book);

  // The action returns the authoritative BookView (with reflowed codes); adopt it
  // whenever a builder mutation resolves. Adjusted while rendering, not in an
  // effect, so the stale book never paints
  // (https://react.dev/learn/you-might-not-need-an-effect#adjusting-some-state-when-a-prop-changes).
  const [adoptedData, setAdoptedData] = useState(fetcher.data);
  if (fetcher.state === "idle" && fetcher.data !== adoptedData) {
    setAdoptedData(fetcher.data);
    const next =
      fetcher.data && "book" in fetcher.data
        ? (fetcher.data as { book?: BookView }).book
        : undefined;
    if (next) setBook(next);
  }

  // The interim PDF Form triggers a loader revalidation; adopt the reloaded book.
  const [adoptedLoaderBook, setAdoptedLoaderBook] = useState(loaderData.book);
  if (loaderData.book !== adoptedLoaderBook) {
    setAdoptedLoaderBook(loaderData.book);
    setBook(loaderData.book);
  }

  const busy = fetcher.state !== "idle";
  // A move is shown at once and saved behind it, so the board stays usable (and the pressed control keeps focus)
  // while it saves; any other save under way disables it.
  const boardBusy = busy && fetcher.formData?.get("intent") !== "reorder";
  const published = book?.status === "published";
  const editable = Boolean(book) && !published;

  // A move on the board: every section's new order, shown at once and saved. The action answers with the
  // reflowed codes, which the book adopts above.
  function submitReorder(lists: Record<string, string[]>) {
    // A second move while one saves could reach the server first: it waits for the answer.
    if (!book || fetcher.state !== "idle") return;
    const byId = new Map(book.sections.flatMap((s) => s.entries).map((e) => [e.entryId, e]));
    const sections = book.sections.map((s) => ({
      ...s,
      entries: (lists[s.sectionId] ?? []).flatMap((id) => byId.get(id) ?? []),
    }));
    setBook({ ...book, sections });
    void fetcher.submit(
      {
        intent: "reorder",
        arrangement: JSON.stringify(arrangementFrom(sections)),
      },
      { method: "post" },
    );
  }

  function toggleIncluded(entryId: string, included: boolean) {
    void fetcher.submit(
      { intent: "setIncluded", entryId, included: String(included) },
      { method: "post" },
    );
  }

  return (
    <AdminPage
      title="Abstract Book"
      edition={edition}
      actions={
        book ? (
          published ? (
            <RowAction
              intent="reopen"
              fields={{}}
              fetcher={fetcher}
              variant="default"
              disabled={busy}
            >
              Reopen to Edit
            </RowAction>
          ) : (
            <RowAction
              intent="publish"
              fields={{}}
              fetcher={fetcher}
              variant="primary"
              disabled={busy}
            >
              Publish
            </RowAction>
          )
        ) : null
      }
    >
      <FormStatus status={status} />

      {!book ? (
        <Empty
          kind="nothing-yet"
          title="No book yet. Generate a draft from the accepted abstracts."
          action={
            <IntentForm
              intent="generate"
              fetcher={fetcher}
              submit="Generate Draft Book"
              busy="Generating..."
              disabled={busy}
            />
          }
        />
      ) : (
        <>
          {!published && book.missingCount + book.droppedCount + book.misplacedCount > 0 ? (
            <Banner tone="warn">
              {book.missingCount > 0
                ? `${book.missingCount} abstract${book.missingCount === 1 ? " was" : "s were"} accepted after this book was generated and ${book.missingCount === 1 ? "is" : "are"} not in it. `
                : ""}
              {book.droppedCount > 0
                ? `${book.droppedCount} ${book.droppedCount === 1 ? "entry is" : "entries are"} no longer accepted and will not print. `
                : ""}
              {book.misplacedCount > 0
                ? `${book.misplacedCount} ${book.misplacedCount === 1 ? "entry is" : "entries are"} in a section that does not match ${book.misplacedCount === 1 ? "its" : "their"} level, format, or topic. `
                : ""}
              Regenerate the book to bring it up to date; that resets the arrangement.
            </Banner>
          ) : null}
          <Panel size="sm">
            <div className="cap-cluster">
              <Pill tone={published ? "ok" : "warn"}>{published ? "Published" : "Draft"}</Pill>
              <Text as="span" size="small" tone="muted">
                {joinMeta([
                  `${book.includedCount} included`,
                  published && book.publishedAt
                    ? `published ${formatDate(book.publishedAt, DATE_TIME)}`
                    : null,
                ])}
              </Text>
              <span className="cap-cluster cap-push">
                <ButtonLink
                  href={`/admin/editions/${edition.id}/book/preview`}
                  target="_blank"
                  rel="noreferrer"
                  size="sm"
                >
                  Open Preview
                  <span className="cap-sr-only"> (opens in a new tab)</span>
                </ButtonLink>
                <ConfirmForm
                  intent="generate"
                  fields={{}}
                  fetcher={fetcher}
                  variant="default"
                  disabled={busy || published}
                  title={published ? "Reopen the book before regenerating." : undefined}
                  confirm={{
                    title: "Regenerate the Book?",
                    lead: "This rebuilds the arrangement from the accepted abstracts and discards manual ordering.",
                    action: "Regenerate",
                  }}
                >
                  Regenerate
                </ConfirmForm>
              </span>
            </div>
          </Panel>

          {published ? null : (
            <Text size="small" tone="muted">
              Publishing freezes the codes.
            </Text>
          )}

          {book.sections.length === 0 ? (
            <Empty kind="nothing-yet" title="No sections." />
          ) : (
            <SortableBoard
              aria-label="Abstract book sections"
              className="sort-book"
              steps="bordered"
              grip={false}
              itemClassName={(entry) => (entry.included ? undefined : "book-excluded")}
              lanes={book.sections.map((section) => ({
                id: section.sectionId,
                label: section.title,
                items: section.entries,
              }))}
              getId={(entry) => entry.entryId}
              getLabel={(entry) =>
                [entry.code, richTextPlain(entry.title)].filter(Boolean).join(" ")
              }
              readOnly={published}
              busy={boardBusy}
              empty="Empty. Drag an abstract here."
              onMove={submitReorder}
              renderLaneHead={(lane) => <Title size={5}>{lane.label}</Title>}
              renderControls={(entry) =>
                editable ? (
                  <Check
                    label={
                      <>
                        Include
                        <span className="cap-sr-only">
                          {" "}
                          {entry.code ?? richTextPlain(entry.title)}
                        </span>
                      </>
                    }
                    checked={entry.included}
                    disabled={busy}
                    onChange={(e) => toggleIncluded(entry.entryId, e.target.checked)}
                  />
                ) : null
              }
              renderItem={(entry) => (
                <span className="book-entry">
                  <Text as="span" size="tiny" tone="muted" className="cap-num cap-keep time-col">
                    {entry.code ?? "-"}
                  </Text>
                  <span className="cap-grow cap-stack" data-gap="1">
                    {/* Title is stored sanitized (em/sup/sub only). */}
                    <RichText
                      as="span"
                      className="cap-text"
                      data-weight="strong"
                      html={entry.title}
                    />
                    <Text as="span" size="tiny" tone="muted">
                      {joinMeta([
                        entry.presentingAuthorName ?? "No presenter",
                        entry.levelLabel,
                        entry.formatLabel,
                      ])}
                    </Text>
                  </span>
                  {editable ? null : (
                    <Text as="span" size="tiny" tone="muted">
                      {entry.included ? "" : "Excluded"}
                    </Text>
                  )}
                </span>
              )}
            />
          )}
        </>
      )}

      {/* The published book's PDF, made on publish and again from here. Publish to Archive makes it public. */}
      <GeneratedFile
        title="Book PDF"
        record={pdf?.record}
        downloadHref={`/admin/editions/${edition.id}/book/download`}
        downloadLabel="Download Book PDF"
        generateLabel="Generate Book PDF"
        regenerateLabel="Regenerate Book PDF"
        generate={published}
        fields={{ intent: "pdf-make" }}
        busy={busy}
        renderForm={({ className, children }) => (
          <fetcher.Form method="post" className={className}>
            {children}
          </fetcher.Form>
        )}
        messages={{
          generating: "The PDF is being made. Refresh in a minute.",
          failed:
            "The PDF could not be made. Try again, and tell the site owner if it keeps failing.",
          ...(pdf?.generatedAt
            ? pdfMadeWords(pdf.generatedAt, "Regenerate it to include them.", pdf.abstractCount)
            : {}),
        }}
      >
        {pdf?.record.generatedAt ? (
          pdf.status === "published" ? (
            <Status tone="ok">Published to the Archive</Status>
          ) : (
            <RowAction
              intent="pdf-publish"
              fields={{ documentId: pdf.id }}
              fetcher={fetcher}
              variant="default"
              disabled={busy}
            >
              Publish to Archive
            </RowAction>
          )
        ) : null}
      </GeneratedFile>
    </AdminPage>
  );
}
