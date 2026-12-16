/** Footer links to the legal pages. Used on the landing page, the join/public shell and the app shell. */
import Link from "next/link";

export function LegalLinks({ className = "" }: { className?: string }) {
  return (
    <nav aria-label="Legal" className={`flex items-center gap-3 text-[13px] text-muted-foreground ${className}`}>
      <Link href="/privacy" className="underline-offset-4 hover:text-foreground hover:underline">
        Privacy
      </Link>
      <span aria-hidden>·</span>
      <Link href="/terms" className="underline-offset-4 hover:text-foreground hover:underline">
        Terms
      </Link>
    </nav>
  );
}
