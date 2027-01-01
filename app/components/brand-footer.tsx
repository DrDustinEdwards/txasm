import { TEXAS_STATE_PATH } from "~/lib/brand-svg";

/**
 * TXASM footer wordmark: "Texas" + Texas state glyph + "Branch".
 * The text is real Inter (inherits --font-sans); only the state is inline SVG.
 * Colors read theme tokens and follow the [data-theme] toggle. Brand tokens are
 * first choice; --link / --accent are fallbacks that also flip on toggle, so the
 * mark can never get stuck on one theme.
 */
export function BrandFooter() {
  const word = {
    fontSize: "1.75rem",
    fontWeight: 600,
    letterSpacing: "-0.01em",
    lineHeight: 1,
  };

  return (
    // The sizes are rem, so the wordmark follows the reader's text size, and the row wraps, so wide text spacing
    // at 320 px never makes the page scroll sideways (WCAG 1.4.4, 1.4.12).
    <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "0.2rem 0.7rem" }}>
      <span style={{ ...word, color: "var(--brand-blue, var(--accent-text))" }}>Texas</span>
      <svg
        viewBox="0 0 200 190"
        role="img"
        aria-label="Texas"
        style={{ height: "2rem", width: "auto", color: "var(--muted)" }}
      >
        <path d={TEXAS_STATE_PATH} fill="currentColor" />
      </svg>
      <span style={{ ...word, color: "var(--brand-red, var(--accent))" }}>Branch</span>
    </div>
  );
}
