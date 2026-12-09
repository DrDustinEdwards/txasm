import type { ContentsEntry } from "~/lib/meeting-display";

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
          {parts.length > 1 ? <h2 className="abstracts-jump-head">{part.title}</h2> : null}
          <ul>
            {part.entries.map((e) => (
              <li key={e.anchor}>
                <a href={`${base}#${e.anchor}`}>
                  {e.label}
                  <span className="abstracts-count">{e.count}</span>
                </a>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </nav>
  );
}
