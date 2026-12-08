"use client";
import { AdminOnly } from "@/components/admin/admin-only";
import { AuditLog } from "@/components/admin/audit-log";

/** Task 12.3: audit log (this neighbourhood only; scoped server-side). */
export default function AuditPage() {
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold tracking-tight">Audit log</h1>
      <AdminOnly>
        <AuditLog />
      </AdminOnly>
    </div>
  );
}
