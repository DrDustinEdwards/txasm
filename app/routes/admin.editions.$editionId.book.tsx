import { Text, Title } from "capsomer/react/text";
import { Stack } from "capsomer/react/stack";
import { useState } from "react";
import { Panel } from "capsomer/react/panel";
import { Banner } from "capsomer/react/banner";
import { Form, useFetcher } from "react-router";
import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { SortableBoard } from "capsomer/react/sortable-list";
// Capsomer's sortable list styles, loaded with the routes that use it rather than on every page.
import "capsomer/sortable-list.css";
import { EditionPageHead } from "~/components/edition-page-head";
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
import { publishArrangedBook } from "~/lib/book-pdf.server";
import { DATE_TIME } from "~/lib/format";
import { formatDate } from "capsomer/behavior/time";
import { richTextPlain } from "capsomer/behavior/rich-text-field";
import { readForm } from "@dustinedwards/site-runtime/body";
import { formError, FORM_LIMIT } from "~/lib/form.server";
import { confirmSubmit } from "capsomer/behavior/confirm-dialog";
import { GeneratedFile } from "capsomer/react/generated-file";
import { Pill, Status } from "capsomer/react/status";
import { Empty } from "capsomer/react/empty";
import { ButtonLink } from "capsomer/react/link";
import { StaticStatTile, StatTiles } from "capsomer/react/stat-tile";
import "capsomer/stat-tile.css";
import "~/styles/admin-pages.css";
import { Time } from "capsomer/react/time";
import { RichText } from "capsomer/react/trusted-html";
import generatedFile from "~/styles/generated-file.css?url";

export const links: Route.LinksFunction = () => [{ rel: "stylesheet", href: generatedFile }];

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Abstract book builder"));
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

// Generate, arrange, and publish are the builder. publish also produces the
// arranged PDF (best-effort, gated on Browser Rendering) and delivers it through
// the document/R2 path; pdf-publish flips that PDF to public in the archive.
export async function action({ request, context, params }: Route.ActionArgs) {
  const { actor } = await requireChair(request, params.editionId);
  const { env } = context.get(cloudflareContext);
  const da = getDataAccess(env);
  const editionId = params.editionId;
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
      const outcome = await publishArrangedBook(
        env,
        da,
        actor,
        editionId,
        new URL(request.url).origin,
      );
      const book = await da.books.get(actor, editionId);
      const note =
        outcome === "ready"
          ? " The PDF is ready."
          : outcome === "kept-previous"
            ? " The new PDF could not be made, so the earlier one is still the one people can download. Publish again to try once more."
            : " The PDF could not be made yet. The book is not in the public archive until its PDF exists, so publish again in a few minutes.";
      return { ok: `Book published. Codes are frozen.${note}`, book };
    }
    if (intent === "reopen") {
      const book = await da.books.reopen(actor, editionId);
      return { ok: "Reopened for editing.", book };
    }
    if (intent === "pdf-publish") {
      await da.documents.publish(actor, String(form.get("documentId") ?? ""));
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
    if (!book) return;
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
    <Stack gap={6}>
      <EditionPageHead title="Abstract book builder" edition={edition} />

      <FormStatus status={status} />

      {!book ? (
        <Empty
          kind="nothing-yet"
          title="No book yet. It is built from the accepted abstracts."
          action={
            <fetcher.Form method="post">
              <input type="hidden" name="intent" value="generate" />
              <button type="submit" disabled={busy} className="cap-btn" data-variant="primary">
                {busy ? "Generating..." : "Generate draft book"}
              </button>
            </fetcher.Form>
          }
        />
      ) : (
        <>
          {!published && (book.missingCount > 0 || book.droppedCount > 0) ? (
            <Banner tone="warn">
              {book.missingCount > 0
                ? `${book.missingCount} abstract${book.missingCount === 1 ? " was" : "s were"} accepted after this book was generated and ${book.missingCount === 1 ? "is" : "are"} not in it. `
                : ""}
              {book.droppedCount > 0
                ? `${book.droppedCount} ${book.droppedCount === 1 ? "entry is" : "entries are"} no longer accepted and will not print. `
                : ""}
              Regenerate the book to bring it up to date; that resets the arrangement.
            </Banner>
          ) : null}
          <Panel size="sm">
            <div className="cap-cluster">
              <Pill tone={published ? "ok" : "warn"}>{published ? "Published" : "Draft"}</Pill>
              <Text as="span" size="small" tone="muted">
                {book.includedCount} included
                {book.publishedAt ? ` . published ${formatDate(book.publishedAt, DATE_TIME)}` : ""}
              </Text>
              <span className="cap-cluster cap-push">
                <ButtonLink
                  href={`/admin/editions/${edition.id}/book/preview`}
                  target="_blank"
                  rel="noreferrer"
                  size="sm"
                >
                  Open preview
                  <span className="cap-sr-only"> (opens in a new tab)</span>
                </ButtonLink>
                {published ? (
                  <fetcher.Form method="post">
                    <input type="hidden" name="intent" value="reopen" />
                    <button type="submit" disabled={busy} className="cap-btn" data-size="sm">
                      Reopen to edit
                    </button>
                  </fetcher.Form>
                ) : (
                  <fetcher.Form method="post">
                    <input type="hidden" name="intent" value="publish" />
                    <button
                      type="submit"
                      disabled={busy}
                      className="cap-btn"
                      data-variant="primary"
                      data-size="sm"
                    >
                      Publish
                    </button>
                  </fetcher.Form>
                )}
                <fetcher.Form
                  method="post"
                  onSubmit={(e) =>
                    confirmSubmit(e, {
                      title: "Regenerate the book?",
                      lead: "This rebuilds the arrangement from the accepted abstracts and discards manual ordering.",
                      action: "Regenerate",
                    })
                  }
                >
                  <input type="hidden" name="intent" value="generate" />
                  <button
                    type="submit"
                    disabled={busy || published}
                    title={published ? "Reopen the book before regenerating." : undefined}
                    className="cap-btn"
                    data-size="sm"
                  >
                    Regenerate
                  </button>
                </fetcher.Form>
              </span>
            </div>
          </Panel>

          <div className="tiles-compact">
            <StatTiles label="The book so far" layout="grid">
              <StaticStatTile label="Sections" figure={book.sections.length} />
              <StaticStatTile
                label="Abstracts in the book"
                figure={book.includedCount}
                detail={`of ${book.sections.reduce((n, sec) => n + sec.entries.length, 0)}`}
              />
            </StatTiles>
          </div>

          <Text size="small" tone="muted">
            {published
              ? "This book is published and its codes are frozen. Reopen it to edit the arrangement."
              : "Publishing freezes the codes."}
          </Text>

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
                  <Text as="label" data-gap="2" size="tiny" className="cap-cluster">
                    <input
                      type="checkbox"
                      checked={entry.included}
                      disabled={busy}
                      onChange={(e) => toggleIncluded(entry.entryId, e.target.checked)}
                    />
                    In
                  </Text>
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
                      {entry.presentingAuthorName ?? "No presenter"}
                      {entry.levelLabel ? ` . ${entry.levelLabel}` : ""}
                      {entry.formatLabel ? ` . ${entry.formatLabel}` : ""}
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

      {/* The published book's PDF, produced on publish (Browser Rendering) and
          delivered through the document/R2 path. Publishing the book is what makes
          it, so the panel has no Generate button. Publish it to the public archive. */}
      <GeneratedFile
        title="Book PDF"
        record={pdf?.record}
        downloadHref={`/admin/editions/${edition.id}/book/download`}
        generate={false}
        messages={{
          generating: "The PDF is being made. Refresh in a minute.",
          failed:
            "The PDF could not be made. Publish the book again to try once more, and tell the site owner if it keeps failing. The book is not in the public archive until its PDF exists; the preview above shows what it holds.",
          ...(pdf?.generatedAt && typeof pdf.abstractCount === "number"
            ? {
                ready: (
                  <>
                    Made <Time at={pdf.generatedAt} format="exact" />, {pdf.abstractCount}{" "}
                    abstracts.
                  </>
                ),
              }
            : {}),
        }}
      >
        {pdf?.record.generatedAt ? (
          pdf.status === "published" ? (
            <Status tone="ok">Published to the archive</Status>
          ) : (
            <Form method="post">
              <input type="hidden" name="intent" value="pdf-publish" />
              <input type="hidden" name="documentId" value={pdf.id} />
              <button type="submit" className="cap-btn">
                Publish to archive
              </button>
            </Form>
          )
        ) : null}
      </GeneratedFile>
    </Stack>
  );
}
