"use client";
import { PageHeader } from "@/components/app/page-header";
import { AdminOnly } from "@/components/admin/admin-only";
import { InvitesPanel } from "@/components/admin/invites-panel";
import { MembersPanel } from "@/components/admin/members-panel";

/** Task 12.2: members, roles, invites. */
export default function MembersPage() {
  return (
    <div className="flex flex-col gap-8">
      <PageHeader title="Members" description="Approve new members, manage roles and Trusted Lenders, and send invites." />
      <AdminOnly>
        <MembersPanel />
        <InvitesPanel />
      </AdminOnly>
    </div>
  );
}
