"use client";
import { PageHeader } from "@/components/app/page-header";
import { AdminOnly } from "@/components/admin/admin-only";
import { AuditLog } from "@/components/admin/audit-log";

/** Task 12.3: audit log (this neighbourhood only; scoped server-side). */
export default function AuditPage() {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Audit log" description="Every sensitive change in this neighbourhood, newest first." />
      <AdminOnly>
        <AuditLog />
      </AdminOnly>
    </div>
  );
}
