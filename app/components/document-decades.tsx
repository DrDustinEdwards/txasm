import documentList from "~/styles/document-list.css?url";
import homeStyles from "~/styles/home-officers.css?url";
import { Link } from "capsomer/react/link";
import { Title } from "capsomer/react/text";

interface DecadeDoc {
  slug: string;
  title: string;
  year: number | null;
  editor: string | null;
}

interface DecadeRow {
  key: string;
  title: string;
  href: string;
  detail?: string;
}

// A series of documents grouped by decade, newest first, each group a Capsomer row list. The title already names the
// season and year, so a row's second line carries only what the title does not: the editor.
function documentDecades(docs: readonly DecadeDoc[], basePath: string) {
  const groups = new Map<string, DecadeRow[]>();
  for (const d of docs) {
    const key = d.year ? `${Math.floor(d.year / 10) * 10}s` : "Dates not recorded";
    const row = {
      key: d.slug,
      title: d.title,
      href: `${basePath}/${d.slug}`,
      detail: d.editor ? `Editor: ${d.editor}` : undefined,
    };
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  return [...groups.entries()].map(([title, rows]) => ({
    id: `decade-${title.replace(/\W+/g, "-").toLowerCase()}`,
    title,
    docs: rows,
  }));
}

export function DocumentDecades({
  docs,
  basePath,
}: {
  docs: readonly DecadeDoc[];
  basePath: string;
}) {
  const groups = documentDecades(docs, basePath);
  return (
    <div className="ho-decades">
      {groups.length > 2 ? (
        <nav aria-label="Jump to a decade" className="ho-jump">
          {groups.map((g) => (
            <a key={g.id} href={`#${g.id}`}>
              {g.title}
            </a>
          ))}
        </nav>
      ) : null}
      <div className="ho-decade-grid">
        {groups.map((g) => (
          <section key={g.id} id={g.id} className="ho-decade" aria-labelledby={`${g.id}-title`}>
            <Title as="h2" size={5} id={`${g.id}-title`}>
              {g.title}
            </Title>
            <ul className="ho-doc-grid" aria-labelledby={`${g.id}-title`}>
              {g.docs.map((d) => (
                <li key={d.key}>
                  <Link to={d.href}>{d.title}</Link>
                  {d.detail ? <span className="ho-inst">{d.detail}</span> : null}
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}

/** The stylesheets of a page that shows this list: a route exports it as its `links`. */
export const documentListLinks = () => [
  { rel: "stylesheet", href: documentList },
  { rel: "stylesheet", href: homeStyles },
];
