"use client";
/**
 * FROZEN SHARED SHELL (Wave 0). Header + tenant nav for app/n/[slug]/(app)/layout.tsx.
 * Slots are filled by Wave 1 agents WITHOUT editing this file:
 *   - `switcher` ← ui-public-tenancy (NeighbourhoodSwitcher)
 *   - `chatBadge` ← ui-chat (UnreadBadge)
 */
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { UserButton } from "@clerk/nextjs";
import { cn } from "@/lib/utils";

export type NavItem = { href: string; label: string; badge?: ReactNode };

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
  return (
    <div className="flex min-h-screen flex-col">
      <header className="border-b">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-4 px-4">
          <Link href="/" className="font-semibold tracking-tight">
            LendLoop
          </Link>
          <span className="text-sm text-muted-foreground" aria-label="Active neighbourhood">
            {tenantName}
          </span>
          <div className="ml-auto flex items-center gap-3">
            {switcher}
            <UserButton />
          </div>
        </div>
        <nav aria-label="Main" className="mx-auto flex max-w-6xl gap-1 overflow-x-auto px-4 pb-2">
          {nav.map((item) => {
            const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm whitespace-nowrap",
                  active ? "bg-muted font-medium" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {item.label}
                {item.badge}
              </Link>
            );
          })}
        </nav>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6">{children}</main>
    </div>
  );
}
