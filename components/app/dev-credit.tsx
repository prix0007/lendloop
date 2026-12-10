/** Small "made by" watermark, bottom-right on every page. Sits below dialogs and the tour (z-30). */
import { BrandMark } from "@/components/app/brand-mark";

export const DEV_CREDIT_URL = "https://prix0007.dev";

export function DevCredit() {
  return (
    <a
      href={DEV_CREDIT_URL}
      target="_blank"
      rel="noopener noreferrer"
      aria-label="Made by prix0007.dev (opens in a new tab)"
      className="fixed right-3 bottom-3 z-30 flex items-center gap-1.5 rounded-full border bg-background/85 py-1 pr-3 pl-1 text-xs font-medium text-muted-foreground shadow-card backdrop-blur transition-colors hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none print:hidden"
    >
      <BrandMark className="size-5" />
      <span>
        made by <span className="font-semibold text-foreground">prix0007.dev</span>
      </span>
    </a>
  );
}
