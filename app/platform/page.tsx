"use client";
import { PlatformAdminsPanel, TenantsPanel } from "@/components/platform/tenants-panel";
import { PlatformDashboard } from "@/components/platform/platform-dashboard";
import { PlatformGate } from "@/components/platform/platform-gate";

/** Task 12.4: platform admins only. Non-admins see a not-authorised message and no data. */
export default function PlatformPage() {
  return (
    <main className="mx-auto flex max-w-6xl flex-col gap-8 p-8">
      <h1 className="text-2xl font-semibold tracking-tight">Platform</h1>
      <PlatformGate>
        <PlatformDashboard />
        <TenantsPanel />
        <PlatformAdminsPanel />
      </PlatformGate>
    </main>
  );
}
