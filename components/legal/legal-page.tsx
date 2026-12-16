/** Frame for the public legal pages: brand header, readable column, "last updated" line, footer links. */
import Link from "next/link";
import { BrandMark } from "@/components/app/brand-mark";
import { LegalLinks } from "@/components/legal/legal-links";
import { LEGAL } from "@/lib/legal";

export function LegalPage({ title, intro, children }: { title: string; intro: string; children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col bg-background">
      <header className="border-b">
        <div className="mx-auto flex h-16 w-full max-w-3xl items-center px-4 sm:px-6">
          <Link href="/" className="flex items-center gap-2 font-semibold tracking-tight">
            <BrandMark />
            <span className="text-lg">LendLoop</span>
          </Link>
        </div>
      </header>
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-10 sm:px-6 sm:py-14">
        <article className="flex flex-col gap-6 text-[15px] leading-relaxed [&_h2]:mt-4 [&_h2]:text-lg [&_h2]:font-semibold [&_h2]:text-foreground [&_li]:ml-5 [&_li]:list-disc [&_p]:text-muted-foreground [&_ul]:flex [&_ul]:flex-col [&_ul]:gap-1.5 [&_ul]:text-muted-foreground">
          <header className="flex flex-col gap-2">
            <h1 className="text-3xl font-semibold tracking-tight">{title}</h1>
            <p className="text-sm text-muted-foreground">Last updated {LEGAL.updated}</p>
            <p className="text-muted-foreground">{intro}</p>
          </header>
          {children}
        </article>
      </main>
      <footer className="border-t">
        <div className="mx-auto w-full max-w-3xl px-4 py-6 sm:px-6">
          <LegalLinks />
        </div>
      </footer>
    </div>
  );
}
