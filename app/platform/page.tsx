"use client";
import { PageHeader } from "@/components/app/page-header";
import { PlatformAdminsPanel, TenantsPanel } from "@/components/platform/tenants-panel";
import { PlatformDashboard } from "@/components/platform/platform-dashboard";
import { PlatformGate } from "@/components/platform/platform-gate";
import { RequestsPanel } from "@/components/platform/requests-panel";

/** Task 12.4: platform admins only. Non-admins see a not-authorised message and no data. */
export default function PlatformPage() {
  return (
    <main className="mx-auto flex w-full max-w-6xl flex-col gap-8 px-4 py-8 sm:px-6">
      <PageHeader title="Platform" description="Neighbourhoods, platform admins and health across every tenant." />
      <PlatformGate>
        <PlatformDashboard />
        <RequestsPanel />
        <TenantsPanel />
        <PlatformAdminsPanel />
      </PlatformGate>
    </main>
  );
}
