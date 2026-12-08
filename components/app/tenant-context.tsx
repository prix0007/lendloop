"use client";
/**
 * FROZEN CONTRACT (Wave 0). Active-neighbourhood context. Provided once by
 * app/n/[slug]/(app)/layout.tsx after `api.tenants.bySlug` resolves; every tenant page reads
 * `useTenant().tenantId` and passes it to every Convex call. Never parse the slug in pages.
 */
import { createContext, useContext, type ReactNode } from "react";
import type { TenantContext } from "@/convex/lib/views";

const Ctx = createContext<TenantContext | null>(null);

export function TenantProvider({ value, children }: { value: TenantContext; children: ReactNode }) {
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useTenant() {
  const t = useContext(Ctx);
  if (!t) throw new Error("useTenant() must be used inside app/n/[slug]/(app)/layout.tsx");
  return {
    ...t,
    tenantId: t._id,
    isAdmin: t.viewerRole === "admin" || t.oversight,
    /** Build in-tenant links: href("/tools") → "/n/<slug>/tools" */
    href: (path: string) => `/n/${t.slug}${path.startsWith("/") ? path : `/${path}`}`,
  };
}
