import documentList from "~/styles/document-list.css?url";
import homeStyles from "~/styles/home-officers.css?url";
import { Link } from "capsomer/react/link";

interface IndexDoc {
  slug: string;
  title: string;
  year: number | null;
  editor: string | null;
}

// A series of documents as one list, in the order given (newest first). The title already names the season and year,
// so a row's second line carries only what the title does not: the editor.
export function DocumentIndex({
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
