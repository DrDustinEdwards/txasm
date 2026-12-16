import documentList from "~/styles/document-list.css?url";
import homeStyles from "~/styles/home-officers.css?url";
import { Link } from "capsomer/react/link";
import { Empty } from "capsomer/react/empty";
import { Stack } from "capsomer/react/stack";
import { Title } from "capsomer/react/text";

interface IndexDoc {
  slug: string;
  title: string;
  year: number | null;
  editor: string | null;
}

// A series of documents as one list, in the order given (newest first). The title already names the season and year,
// so a row's second line carries only what the title does not: the editor.
function DocumentIndex({
  docs,
  basePath,
  label,
}: {
  docs: readonly IndexDoc[];
  basePath: string;
  label: string;
}) {
  return (
    <ul className="ho-doc-grid" aria-label={label}>
      {docs.map((d) => (
        <li key={d.slug}>
          <Link to={`${basePath}/${d.slug}`}>{d.title}</Link>
          {d.editor ? <span className="ho-inst">Editor: {d.editor}</span> : null}
        </li>
      ))}
    </ul>
  );
}

/** The stylesheets of a page that shows this list: a route exports it as its `links`. */
export const documentListLinks = () => [
  { rel: "stylesheet", href: documentList },
  { rel: "stylesheet", href: homeStyles },
];

/** A public page that lists one series of documents under its h1, or says there are none yet. */
export function DocumentCollection({
  title,
  docs,
  basePath,
  label,
  empty,
}: {
  title: string;
  docs: readonly IndexDoc[];
  basePath: string;
  label: string;
  empty: string;
}) {
  return (
    <Stack gap={6}>
      <Title as="h1" size={2}>
        {title}
      </Title>
      <section aria-label={label}>
        {docs.length === 0 ? (
          <Empty kind="nothing-yet" title={empty} />
        ) : (
          <DocumentIndex docs={docs} basePath={basePath} label={label} />
        )}
      </section>
    </Stack>
  );
}
