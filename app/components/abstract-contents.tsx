import { Title } from "capsomer/react/text";
import type { ContentsEntry } from "~/lib/meeting-display";

/** How many abstracts a heading or a link stands for: the number set small beside the name, read as ", 29 abstracts"
 * (without the hidden words a reader hears "General Microbiology29"). */
export function AbstractCount({ count }: { count: number }) {
  return (
    <span className="abstracts-count">
      <span className="cap-sr-only">, </span>
      {count}
      <span className="cap-sr-only">{count === 1 ? " abstract" : " abstracts"}</span>
    </span>
  );
}

/** A meeting's abstracts by oral session and by topic, each with its count, linking to its place on the abstracts
 * page (`base` is that page's address from elsewhere, "" on the page itself). */
export function AbstractContents({
  contents,
  base = "",
}: {
  contents: { sessions: ContentsEntry[]; topics: ContentsEntry[] };
  base?: string;
}) {
  const parts = [
    { id: "sessions", title: "Oral Sessions", entries: contents.sessions },
    { id: "topics", title: "Topics", entries: contents.topics },
  ].filter((p) => p.entries.length > 0);
  if (parts.length === 0) return null;
  return (
    <nav className="abstracts-jump" aria-label="Abstracts by session and topic">
      {parts.map((part) => (
        <div key={part.id}>
          {parts.length > 1 ? (
            <Title as="h2" size={5}>
              {part.title}
            </Title>
          ) : null}
          <ul>
            {part.entries.map((e) => (
              <li key={e.anchor}>
                <a href={`${base}#${e.anchor}`}>
                  {e.label}
                  <AbstractCount count={e.count} />
                </a>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </nav>
  );
}
