import type { CSSProperties, ReactNode } from "react";
import { lastSpan, tileSteps } from "~/lib/tile-columns";

/**
 * A block of stat tiles whose column count follows the room the block has (its own width, so the menu beside it counts)
 * and the number of tiles, so the last row is never one small tile alone: where every column count would leave one, that last tile takes the whole row. Put Capsomer's StatTiles inside, and pass the
 * number of tiles it holds. Written to move to Capsomer unchanged; its rules are in app/styles/admin-home.css.
 */
export function BalancedTiles({
  count,
  widest = 6,
  children,
}: {
  count: number;
  widest?: number;
  children: ReactNode;
}) {
  const steps = tileSteps(count, widest);
  const style = {
    "--cols-narrow": steps.narrow,
    "--cols-mid": steps.mid,
    "--cols-wide": steps.wide,
    "--cols-full": steps.full,
    "--last-narrow": lastSpan(count, steps.narrow),
    "--last-mid": lastSpan(count, steps.mid),
    "--last-wide": lastSpan(count, steps.wide),
    "--last-full": lastSpan(count, steps.full),
  } as CSSProperties;
  return (
    <div className="stat-host">
      <div className="stat-stack stat-balanced" style={style}>
        {children}
      </div>
    </div>
  );
}
