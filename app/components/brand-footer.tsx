import { PARENT_ORGANIZATION } from "~/lib/brand";
import { TEXAS_STATE_PATH } from "~/lib/brand-svg";

type Props = {
  className?: string;
  /** Wordmark cap size in px. Everything else scales from this. */
  size?: number;
  /** The line under the wordmark (the platform setting). */
  tagline?: string;
};

/**
 * TXASM footer wordmark: "Texas" + Texas state glyph + "Branch", tagline below.
 * All text is real Inter (inherits --font-sans); only the state is inline SVG.
 * Colors read theme tokens and follow the [data-theme] toggle. Brand tokens are
 * first choice; --link / --accent are fallbacks that also flip on toggle, so the
 * mark can never get stuck on one theme.
 */
export function BrandFooter({ className, size = 36, tagline }: Props) {
  const blue = "var(--brand-blue, var(--accent-text))";
  const red = "var(--brand-red, var(--accent))";
  // Sizes in rem (the cap size is px at a 16 px root), so the wordmark follows the reader's text size, and the row
  // wraps, so wide text spacing at 320 px never makes the page scroll sideways (WCAG 1.4.4, 1.4.12).
  const rem = (px: number) => `${(px / 16).toFixed(3)}rem`;

  return (
    <div
      className={className}
      style={{
        display: "inline-flex",
        flexDirection: "column",
        alignItems: "center",
        gap: rem(Math.round(size * 0.22)),
        maxInlineSize: "100%",
      }}
    >
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          justifyContent: "center",
          alignItems: "center",
          gap: `${rem(Math.round(size * 0.1))} ${rem(Math.round(size * 0.38))}`,
        }}
      >
        <span
          style={{
            fontSize: rem(size),
            fontWeight: 600,
            letterSpacing: "-0.01em",
            lineHeight: 1,
            color: blue,
          }}
        >
          Texas
        </span>
        <svg
          viewBox="0 0 200 190"
          role="img"
          aria-label="Texas"
          style={{ height: rem(size * 1.15), width: "auto", color: "var(--muted)" }}
        >
          <path d={TEXAS_STATE_PATH} fill="currentColor" />
        </svg>
        <span
          style={{
            fontSize: rem(size),
            fontWeight: 600,
            letterSpacing: "-0.01em",
            lineHeight: 1,
            color: red,
          }}
        >
          Branch
        </span>
      </div>
      <div
        style={{
          fontSize: rem(Math.round(size * 0.3)),
          textAlign: "center",
          overflowWrap: "anywhere",
          fontWeight: 500,
          letterSpacing: "0.22em",
          color: "var(--muted)",
          textTransform: "uppercase",
        }}
      >
        {tagline || PARENT_ORGANIZATION}
      </div>
    </div>
  );
}
