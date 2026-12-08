"use client";
import { AdminOnly } from "@/components/admin/admin-only";
import { InvitesPanel } from "@/components/admin/invites-panel";
import { MembersPanel } from "@/components/admin/members-panel";

/** Task 12.2: members, roles, invites. */
export default function MembersPage() {
  return (
    <div className="flex flex-col gap-8">
      <h1 className="text-2xl font-semibold tracking-tight">Members</h1>
      <AdminOnly>
        <MembersPanel />
        <InvitesPanel />
      </AdminOnly>
    </div>
  );
}
