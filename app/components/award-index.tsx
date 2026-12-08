import { Link } from "capsomer/react/link";
import { yearRange } from "~/lib/award-format";

interface AwardIndexItem {
  slug: string;
  name: string;
  summary?: string;
  recipientCount: number;
  firstYear: string | null;
  lastYear: string | null;
}

/** The ruled list of awards: name, what it recognizes (when given), and how many recipients over which years. */
export function AwardIndex({ awards }: { awards: AwardIndexItem[] }) {
  return (
    <ul className="aw-index">
      {awards.map((a) => (
        <li key={a.slug}>
          <Link className="aw-index-name" to={`/awards/${a.slug}`}>
            {a.name}
          </Link>
          <p>
            {a.summary && a.summary.length > 160
              ? `${a.summary.slice(0, 157).trimEnd()}...`
              : a.summary}
          </p>
          <span className="aw-index-facts">
            {a.recipientCount > 0
              ? `${a.recipientCount} ${a.recipientCount === 1 ? "recipient" : "recipients"}, ${yearRange(a.firstYear, a.lastYear)}`
              : "No recipients yet"}
          </span>
        </li>
      ))}
    </ul>
  );
}
