import { CalendarCheck, MessageCircle, PackagePlus } from "lucide-react";
import { BrandMark } from "@/components/app/brand-mark";
import { LandingAuthEntry } from "@/components/tenancy/landing-auth-entry";
import { LandingToolList } from "@/components/tenancy/public-tool-list";
import { LegalLinks } from "@/components/legal/legal-links";

const STEPS = [
  {
    icon: PackagePlus,
    title: "List what you own",
    body: "Add the drill, ladder or tent that sits in your garage most of the year.",
  },
  {
    icon: CalendarCheck,
    title: "Request dates",
    body: "Neighbours ask for the days they need it. You approve or decline.",
  },
  {
    icon: MessageCircle,
    title: "Hand it over",
    body: "Agree on pickup in the loan’s chat. A reminder goes out if it’s late.",
  },
];

/** Public landing (task 10.1, restyled per DESIGN.md). Spec public-catalog. All data loads client-side, anonymously. */
export default function LandingPage() {
  return (
    <div className="flex min-h-screen flex-col">
      <header className="border-b">
        <div className="mx-auto flex h-16 w-full max-w-6xl items-center gap-2 px-4 sm:px-6">
          <BrandMark />
          <span className="text-lg font-bold tracking-tight">LendLoop</span>
        </div>
      </header>
      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-16 px-4 py-12 sm:px-6 sm:py-16">
        <section className="flex max-w-2xl flex-col items-start gap-5">
          <p className="rounded-full bg-primary-soft px-3 py-1 text-[13px] font-semibold text-primary">
            Your neighbourhood’s shared shed
          </p>
          <h1 className="text-4xl leading-tight font-bold tracking-tight sm:text-5xl">
            Borrow what you need. Lend what you don&apos;t.
          </h1>
          <p className="text-lg leading-relaxed text-muted-foreground">
            LendLoop connects neighbours so tools get used, not stored: invite-only neighbourhoods, clear requests and
            friendly reminders.
          </p>
          <LandingAuthEntry />
        </section>

        <section aria-labelledby="how-heading" className="flex flex-col gap-6">
          <h2 id="how-heading" className="text-xl font-semibold">
            How it works
          </h2>
          <ol className="grid gap-4 sm:grid-cols-3">
            {STEPS.map((s, i) => (
              <li key={s.title} className="flex flex-col gap-3 rounded-lg border bg-card p-5">
                <span className="flex size-10 items-center justify-center rounded-full bg-primary-soft text-primary">
                  <s.icon aria-hidden className="size-5" />
                </span>
                <p className="font-semibold">
                  <span className="sr-only">Step {i + 1}: </span>
                  {s.title}
                </p>
                <p className="text-sm leading-relaxed text-muted-foreground">{s.body}</p>
              </li>
            ))}
          </ol>
        </section>

        <section aria-labelledby="available-heading" className="flex flex-col gap-6">
          <div className="flex flex-col gap-1">
            <h2 id="available-heading" className="text-xl font-semibold">
              Available to borrow
            </h2>
            <p className="text-sm text-muted-foreground">A taste of what neighbours are sharing right now.</p>
          </div>
          <LandingToolList />
        </section>
      </main>
      <footer className="border-t">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-6 text-[13px] text-muted-foreground sm:px-6">
          <span>LendLoop · a neighbourhood tool-lending board</span>
          <LegalLinks />
        </div>
      </footer>
    </div>
  );
}
