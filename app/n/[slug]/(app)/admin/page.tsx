"use client";
import { PageHeader } from "@/components/app/page-header";
import { Suspense } from "react";
import { AdminLoans } from "@/components/admin/admin-loans";
import { AdminOnly } from "@/components/admin/admin-only";
import { FailuresPanel } from "@/components/admin/failures-panel";
import { ListingsModeration } from "@/components/admin/remove-listing";
import { LoadingList } from "@/components/app/states";

/** Task 12.3: loans, remove listing, automation failures. */
export default function AdminPage() {
  return (
    <div className="flex flex-col gap-8">
      <PageHeader title="Admin" description="All loans, listing moderation and automation failures." />
      <AdminOnly>
        <Suspense fallback={<LoadingList label="Loading loans" />}>
          <AdminLoans />
        </Suspense>
        <FailuresPanel />
        <ListingsModeration />
      </AdminOnly>
    </div>
  );
}
