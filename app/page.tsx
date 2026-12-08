import { LandingAuthEntry } from "@/components/tenancy/landing-auth-entry";
import { LandingToolList } from "@/components/tenancy/public-tool-list";

/** Public landing (task 10.1). Spec public-catalog. All data loads client-side, anonymously. */
export default function LandingPage() {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-10 p-8">
      <header className="flex flex-col items-start gap-4">
        <h1 className="text-4xl font-semibold tracking-tight">LendLoop</h1>
        <p className="text-lg text-muted-foreground">Borrow what you need. Lend what you don&apos;t.</p>
        <LandingAuthEntry />
      </header>
      <section aria-labelledby="available-heading" className="flex flex-col gap-4">
        <h2 id="available-heading" className="text-xl font-semibold">
          Available to borrow
        </h2>
        <LandingToolList />
      </section>
    </main>
  );
}
