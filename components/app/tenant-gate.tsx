"use client";
/**
 * FROZEN SHARED (Wave 0). Resolves /n/<slug> → TenantContext via api.tenants.bySlug (members and
 * platform admins only) and renders the app shell. A non-member sees a not-found message that is
 * identical to an unknown slug (spec tenancy "Tenant isolation").
 * Nav badge/switcher slots are injected via the exported registries — see app-shell.tsx.
 */
import { useConvexAuth, useQuery } from "convex/react";
import type { ReactNode } from "react";
import { api } from "@/convex/_generated/api";
import { AppShell, type NavItem } from "./app-shell";
import { ErrorState, LoadingList } from "./states";
import { TenantProvider } from "./tenant-context";
import { NeighbourhoodSwitcher } from "@/components/tenancy/neighbourhood-switcher";
import { UnreadBadge } from "@/components/chat/unread-badge";
import { IncomingBadge } from "@/components/lending/incoming-badge";
import { OversightRecorder } from "./oversight-recorder";
import { TourProvider } from "@/components/onboarding/tour";
import {
  Hammer,
  Inbox,
  LayoutDashboard,
  MessageCircle,
  ScrollText,
  Send,
  Shield,
  Users,
  Wrench,
} from "lucide-react";

export function TenantGate({ slug, children }: { slug: string; children: ReactNode }) {
  const { isAuthenticated, isLoading } = useConvexAuth();
  const tenant = useQuery(api.tenants.bySlug, isAuthenticated ? { slug } : "skip");

  if (isLoading || (isAuthenticated && tenant === undefined)) {
    return (
      <div className="mx-auto max-w-6xl p-6">
        <LoadingList rows={4} label="Loading neighbourhood" />
      </div>
    );
  }
  if (!tenant) {
    return (
      <div className="mx-auto max-w-xl p-6">
        <ErrorState message="Neighbourhood not found." />
      </div>
    );
  }

  const base = `/n/${tenant.slug}`;
  const isAdmin = tenant.viewerRole === "admin" || tenant.oversight;
  const nav: NavItem[] = [
    { href: `${base}/tools`, label: "Tools", icon: Wrench, tourId: "nav-tools" },
    { href: `${base}/my-listings`, label: "My listings", icon: Hammer, tourId: "nav-my-listings" },
    { href: `${base}/my-requests`, label: "My requests", icon: Send, tourId: "nav-my-requests" },
    {
      href: `${base}/incoming`,
      label: "Incoming",
      icon: Inbox,
      tourId: "nav-incoming",
      badge: <IncomingBadge tenantId={tenant._id} />,
    },
    {
      href: `${base}/chat`,
      label: "Chat",
      icon: MessageCircle,
      tourId: "nav-chat",
      badge: <UnreadBadge tenantId={tenant._id} />,
    },
    ...(isAdmin
      ? ([
          { href: `${base}/dashboard`, label: "Dashboard", icon: LayoutDashboard, group: "admin" },
          { href: `${base}/admin`, label: "Admin", icon: Shield, group: "admin" },
          { href: `${base}/admin/members`, label: "Members", icon: Users, group: "admin" },
          { href: `${base}/admin/audit`, label: "Audit", icon: ScrollText, group: "admin" },
        ] satisfies NavItem[])
      : []),
  ];

  const shell = (
    <AppShell tenantName={tenant.name} nav={nav} switcher={<NeighbourhoodSwitcher currentSlug={tenant.slug} />}>
      {children}
    </AppShell>
  );
  return (
    <TenantProvider value={tenant}>
      <TourProvider tenantName={tenant.name} isAdmin={isAdmin} oversight={tenant.oversight}>
        {/* Platform admin outside the tenant: record oversight (server grant + audit) before ANY tenant query runs. */}
        {tenant.oversight ? <OversightRecorder tenantId={tenant._id}>{shell}</OversightRecorder> : shell}
      </TourProvider>
    </TenantProvider>
  );
}
