import { Banner } from "capsomer/react/banner";
import { Link } from "capsomer/react/link";

/** What the public cannot see yet (publicWaits), said on the chair's own pages, with the way there for who may act. */
export function PublicWaits({
  text,
  editionId,
  canSetUp,
}: {
  text: string | null;
  editionId: string;
  canSetUp: boolean;
}) {
  if (!text) return null;
  return (
    <Banner tone="info">
      {text}
      {canSetUp ? (
        <>
          {" "}
          <Link to={`/admin/editions/${editionId}`}>Change It on the Meeting&apos;s Overview</Link>
        </>
      ) : null}
    </Banner>
  );
}
