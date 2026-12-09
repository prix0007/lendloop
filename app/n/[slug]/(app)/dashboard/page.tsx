"use client";
import { PageHeader } from "@/components/app/page-header";
import { AdminOnly } from "@/components/admin/admin-only";
import { TenantDashboard } from "@/components/dashboard/tenant-dashboard";

/** Task 12.1: live neighbourhood dashboard (admins only; server re-checks). */
export default function DashboardPage() {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Dashboard" description="Live activity, loans and automation health for this neighbourhood." />
      <AdminOnly>
        <TenantDashboard />
      </AdminOnly>
    </div>
  );
}
