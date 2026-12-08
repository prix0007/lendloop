"use client";
import { AdminOnly } from "@/components/admin/admin-only";
import { TenantDashboard } from "@/components/dashboard/tenant-dashboard";

/** Task 12.1: live neighbourhood dashboard (admins only; server re-checks). */
export default function DashboardPage() {
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold tracking-tight">Dashboard</h1>
      <AdminOnly>
        <TenantDashboard />
      </AdminOnly>
    </div>
  );
}
