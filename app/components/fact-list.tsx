import type { ReactNode } from "react";
import { Link } from "capsomer/react/link";
import "~/styles/admin-lists.css";

export interface Fact {
  label: string;
  value: ReactNode;
  href?: string;
}

/** A record's facts as a two-column list, the label beside its value (one per line, so a long page stays short). Written to move to Capsomer. */
export function FactList({ facts }: { facts: readonly Fact[] }) {
  return (
    <dl className="fact-list">
      {facts.map((fact) => (
        <div key={fact.label}>
          <dt>{fact.label}</dt>
          <dd>{fact.href ? <Link to={fact.href}>{fact.value}</Link> : fact.value}</dd>
        </div>
      ))}
    </dl>
  );
}
