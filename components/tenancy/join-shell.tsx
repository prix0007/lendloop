/** Shared frame for signed-out-of-tenant pages (/join, /join/[token], /n/<slug>): brand header, account menu. */
import Link from "next/link";
import { UserButton } from "@clerk/nextjs";
import { BrandMark } from "@/components/app/brand-mark";
import { LegalLinks } from "@/components/legal/legal-links";

export function JoinShell({ children, wide = false }: { children: React.ReactNode; wide?: boolean }) {
  return (
    <div className="flex min-h-dvh flex-col bg-surface-soft/50">
      <header className="border-b bg-background">
        <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between px-4 sm:px-6">
          <Link href="/" className="flex items-center gap-2 font-semibold tracking-tight">
            <BrandMark />
            <span className="text-lg">LendLoop</span>
          </Link>
          <UserButton />
        </div>
      </header>
      <main
        className={`mx-auto flex w-full flex-1 flex-col px-4 py-10 sm:px-6 sm:py-16 ${wide ? "max-w-6xl" : "max-w-xl"}`}
      >
        {children}
      </main>
      <footer className="border-t bg-background">
        <div className={`mx-auto w-full px-4 py-5 sm:px-6 ${wide ? "max-w-6xl" : "max-w-xl"}`}>
          <LegalLinks />
        </div>
      </footer>
    </div>
  );
}
