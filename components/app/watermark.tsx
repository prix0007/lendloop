/**
 * Faint tiled "prix0007.dev" watermark over the whole app. It sits above page content at a very low
 * opacity, so it reads as a watermark without affecting legibility or contrast. It never takes clicks
 * or selection, assistive tech never reads it, and it is hidden in print and in forced-colors mode.
 * Dialogs and the tour (z-50) render above it. Inline SVG pattern: no external or data: image, so the
 * CSP needs no change.
 */
export const WATERMARK_TEXT = "prix0007.dev";

export function Watermark() {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      data-testid="watermark"
      className="pointer-events-none fixed inset-0 z-20 h-full w-full text-foreground opacity-[0.035] select-none print:hidden forced-colors:hidden"
    >
      <defs>
        <pattern id="ll-watermark" width="280" height="180" patternUnits="userSpaceOnUse" patternTransform="rotate(-24)">
          <text x="0" y="40" fill="currentColor" fontSize="15" fontWeight="600" letterSpacing="0.5">
            {WATERMARK_TEXT}
          </text>
          <text x="140" y="130" fill="currentColor" fontSize="15" fontWeight="600" letterSpacing="0.5">
            {WATERMARK_TEXT}
          </text>
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill="url(#ll-watermark)" />
    </svg>
  );
}
