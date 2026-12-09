import { cn } from "@/lib/utils";

/** LendLoop mark: two linked loops (lend ↔ borrow). Decorative; the wordmark carries the name. */
export function BrandMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden className={cn("size-7", className)}>
      <rect width="32" height="32" rx="9" className="fill-primary" />
      <circle cx="12.5" cy="16" r="5.5" fill="none" stroke="white" strokeWidth="2.6" />
      <circle cx="19.5" cy="16" r="5.5" fill="none" stroke="white" strokeWidth="2.6" />
    </svg>
  );
}
