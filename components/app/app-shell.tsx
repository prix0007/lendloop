"use client";
/**
 * SHARED SHELL (Wave 0, restyled by change refine-design-and-onboarding; see DESIGN.md "App header"
 * and "Main nav"). Header + tenant nav for app/n/[slug]/(app)/layout.tsx.
 * Slots: `switcher` (NeighbourhoodSwitcher), per-item `badge` (UnreadBadge).
 * Accessible names of nav links are unchanged ("Tools", "Chat 3 unread messages", …): e2e relies on them.
 */
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Fragment, type ComponentType, type ReactNode } from "react";
import { UserButton } from "@clerk/nextjs";
import { CircleHelp } from "lucide-react";
import { useTour } from "@/components/onboarding/tour";
import { BrandMark } from "./brand-mark";
import { LegalLinks } from "@/components/legal/legal-links";
import { cn } from "@/lib/utils";

export type NavItem = {
  href: string;
  label: string;
  badge?: ReactNode;
  icon?: ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
  /** "admin" items render as a separate group after the member pages. */
  group?: "member" | "admin";
  /** Anchor for the onboarding tour (`data-tour`). */
  tourId?: string;
};

function NavLink({ item, active }: { item: NavItem; active: boolean }) {
  const Icon = item.icon;
  return (
    <Link
      href={item.href}
      aria-current={active ? "page" : undefined}
      data-tour={item.tourId}
      className={cn(
        "relative flex h-11 shrink-0 items-center gap-2 rounded-sm px-3 text-sm font-medium whitespace-nowrap transition-colors duration-150",
        "after:absolute after:inset-x-3 after:-bottom-px after:h-0.5 after:rounded-full after:transition-colors",
        active
          ? "text-foreground after:bg-primary"
          : "text-muted-foreground after:bg-transparent hover:bg-surface-soft hover:text-foreground",
      )}
    >
      {Icon ? <Icon aria-hidden className="size-4" /> : null}
      {item.label}
      {item.badge}
    </Link>
  );
}

function HelpButton() {
  const tour = useTour();
  return (
    <button
      type="button"
      onClick={tour.start}
      data-tour="help"
      aria-label="Take the tour"
      title="Take the tour"
      className="flex size-9 cursor-pointer items-center justify-center rounded-full text-muted-foreground transition-colors duration-150 hover:bg-surface-soft hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/40 focus-visible:outline-none"
    >
      <CircleHelp aria-hidden className="size-5" />
    </button>
  );
}

export function AppShell({
  tenantName,
  nav,
  switcher,
  children,
}: {
  tenantName: string;
  nav: NavItem[];
  switcher?: ReactNode;
  children: ReactNode;
}) {
  const pathname = usePathname();
  // Longest matching href wins, so /admin/members does not also mark /admin as current.
  const activeHref = nav
    .filter((i) => pathname === i.href || pathname.startsWith(`${i.href}/`))
    .sort((a, b) => b.href.length - a.href.length)[0]?.href;
  const memberItems = nav.filter((i) => i.group !== "admin");
  const adminItems = nav.filter((i) => i.group === "admin");

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <header className="sticky top-0 z-40 border-b bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/80">
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-3 px-4 sm:px-6">
          <Link href="/" className="flex items-center gap-2 rounded-sm font-bold tracking-tight">
            <BrandMark />
            <span className="text-lg">LendLoop</span>
          </Link>
          <span
            className="hidden max-w-48 truncate rounded-full bg-surface-soft px-3 py-1 text-sm font-medium text-muted-foreground sm:inline"
            aria-label="Active neighbourhood"
          >
            {tenantName}
          </span>
          <div className="ml-auto flex items-center gap-2">
            <div data-tour="switcher">{switcher}</div>
            <HelpButton />
            <UserButton />
          </div>
        </div>
        <nav
          aria-label="Main"
          className="mx-auto flex max-w-6xl items-center gap-1 overflow-x-auto px-2 [scrollbar-width:none] sm:px-4"
        >
          {memberItems.map((item) => (
            <NavLink key={item.href} item={item} active={item.href === activeHref} />
          ))}
          {adminItems.length > 0 ? (
            <Fragment>
              <span aria-hidden className="mx-2 h-6 w-px shrink-0 bg-border" />
              <div role="group" aria-label="Admin" data-tour="nav-admin" className="flex items-center gap-1">
                {adminItems.map((item) => (
                  <NavLink key={item.href} item={item} active={item.href === activeHref} />
                ))}
              </div>
            </Fragment>
          ) : null}
        </nav>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6">{children}</main>
      <footer className="border-t">
        <div className="mx-auto w-full max-w-6xl px-4 py-5 sm:px-6">
          <LegalLinks />
        </div>
      </footer>
    </div>
  );
}
