import { Link } from "capsomer/react/link";

/**
 * A person's name, linked to their public page only when they have one: a profile is
 * opt-out and rule-driven, so most names on the site stay plain text.
 */
export function PersonLink({ name, profile }: { name: string; profile?: string | null }) {
  return profile ? <Link to={`/people/${profile}`}>{name}</Link> : <>{name}</>;
}
