import { cn } from "@/lib/utils";

/**
 * LendLoop mark: two interlocked loops (lend ↔ borrow). Same drawing as app/icon.svg.
 * Decorative; the wordmark carries the name. Mask ids are static: every instance is identical.
 */
export function BrandMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden className={cn("size-7 shrink-0", className)}>
      <defs>
        <mask id="ll-mark-u1" maskUnits="userSpaceOnUse" x="0" y="0" width="32" height="32">
          <rect width="32" height="32" fill="#fff" />
          <circle cx="16" cy="11.76" r="2.5" fill="#000" />
        </mask>
        <mask id="ll-mark-u2" maskUnits="userSpaceOnUse" x="0" y="0" width="32" height="32">
          <rect width="32" height="32" fill="#fff" />
          <circle cx="16" cy="20.24" r="2.5" fill="#000" />
        </mask>
      </defs>
      <rect width="32" height="32" rx="9" className="fill-primary" />
      <g fill="none" stroke="#fff" strokeWidth="2.6">
        <circle cx="19.5" cy="16" r="5.5" mask="url(#ll-mark-u1)" />
        <circle cx="12.5" cy="16" r="5.5" mask="url(#ll-mark-u2)" />
      </g>
    </svg>
  );
}
