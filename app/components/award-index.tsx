import { Link } from "capsomer/react/link";
import { yearRange } from "~/lib/year-range";

interface AwardIndexItem {
  slug: string;
  name: string;
  summary?: string;
  firstYear: string | null;
  lastYear: string | null;
}

/** The ruled list of awards: name, the old site's sentence on it (when given) and the years on record. */
export function AwardIndex({ awards }: { awards: AwardIndexItem[] }) {
  return (
    <ul className="aw-index">
      {awards.map((a) => (
        <li key={a.slug}>
          <Link className="aw-index-name" to={`/awards/${a.slug}`}>
            {a.name}
          </Link>
          {a.summary ? <p>{a.summary}</p> : null}
          <span className="aw-index-facts">{yearRange(a.firstYear, a.lastYear)}</span>
        </li>
      ))}
    </ul>
  );
}
