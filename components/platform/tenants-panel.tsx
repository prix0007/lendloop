"use client";
/** Neighbourhoods list/create and first-admin assignment (task 12.4). */
import { useQuery } from "convex/react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import type { PlatformTenantRow, UserSearchRow } from "@/convex/lib/views";
import { LIMITS } from "@/convex/lib/validators";
import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { EmptyState, LoadingList } from "@/components/app/states";
import { useAppMutation } from "@/components/app/use-app-mutation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { UserSearch } from "./user-search";

function CreateTenantForm() {
  const create = useAppMutation(api.tenants.create, { success: "Neighbourhood created" });
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [publicCatalog, setPublicCatalog] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const n = name.trim();
    const s = slug.trim().toLowerCase();
    if (n.length < LIMITS.tenantName.min || n.length > LIMITS.tenantName.max) {
      toast.error(`Name must be ${LIMITS.tenantName.min}-${LIMITS.tenantName.max} characters`);
      return;
    }
    if (s.length < LIMITS.tenantSlug.min || s.length > LIMITS.tenantSlug.max || !LIMITS.tenantSlug.pattern.test(s)) {
      toast.error("Slug must be 3-40 characters: lowercase letters, digits and hyphens");
      return;
    }
    const id = await create.run({ name: n, slug: s, publicCatalog });
    if (id) {
      setName("");
      setSlug("");
      setPublicCatalog(false);
    }
  }

  return (
    <form onSubmit={submit} aria-label="Create neighbourhood" className="flex flex-wrap items-end gap-3 rounded-lg border p-3">
      <div className="flex flex-col gap-1">
        <Label htmlFor="tenant-name">Name</Label>
        <Input id="tenant-name" value={name} maxLength={LIMITS.tenantName.max} onChange={(e) => setName(e.target.value)} />
      </div>
      <div className="flex flex-col gap-1">
        <Label htmlFor="tenant-slug">Slug</Label>
        <Input id="tenant-slug" value={slug} maxLength={LIMITS.tenantSlug.max} onChange={(e) => setSlug(e.target.value)} />
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={publicCatalog} onChange={(e) => setPublicCatalog(e.target.checked)} />
        Public catalog
      </label>
      <Button type="submit" disabled={create.pending}>
        Create neighbourhood
      </Button>
    </form>
  );
}

function AssignAdmin({ tenantId, tenantName, user }: { tenantId: Id<"tenants">; tenantName: string; user: UserSearchRow }) {
  const [confirm, setConfirm] = useState(false);
  const assign = useAppMutation(api.platform.assignTenantAdmin, { success: "Admin assigned" });
  return (
    <>
      <Button size="sm" variant="outline" disabled={assign.pending} onClick={() => setConfirm(true)}>
        {`Make ${user.firstName} admin`}
      </Button>
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title={`Make ${user.firstName} an admin of ${tenantName}?`}
        confirmLabel="Assign admin"
        onConfirm={async () => {
          await assign.run({ tenantId, userId: user._id });
        }}
      />
    </>
  );
}

function TenantItem({ row }: { row: PlatformTenantRow }) {
  const [open, setOpen] = useState(false);
  return (
    <li className="flex flex-col gap-2 rounded-lg border p-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span>
          <span className="font-medium">{row.name}</span>{" "}
          <span className="text-muted-foreground">
            /{row.slug} · {row.activeMembers} members · admins: {row.adminFirstNames.length ? row.adminFirstNames.join(", ") : "none"}
          </span>
        </span>
        <span className="flex gap-2">
          <Link className="text-sm underline underline-offset-4" href={`/n/${row.slug}/dashboard`}>
            {`Open ${row.name}`}
          </Link>
          <Button size="sm" variant="outline" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
            {`Assign admin for ${row.name}`}
          </Button>
        </span>
      </div>
      {open ? (
        <UserSearch
          label={`Find a user for ${row.name}`}
          renderActions={(u) => <AssignAdmin tenantId={row._id} tenantName={row.name} user={u} />}
        />
      ) : null}
    </li>
  );
}

export function TenantsPanel() {
  const tenants = useQuery(api.platform.listTenants, {});
  return (
    <section aria-label="Neighbourhoods" className="flex flex-col gap-3">
      <h2 className="text-lg font-medium">Neighbourhoods</h2>
      <CreateTenantForm />
      {tenants === undefined ? (
        <LoadingList rows={3} label="Loading neighbourhoods" />
      ) : tenants.length === 0 ? (
        <EmptyState title="No neighbourhoods yet" description="Create the first one above." />
      ) : (
        <ul className="flex flex-col gap-2">
          {tenants.map((t) => (
            <TenantItem key={t._id} row={t} />
          ))}
        </ul>
      )}
    </section>
  );
}

function PlatformAdminToggle({ user }: { user: UserSearchRow }) {
  const [confirm, setConfirm] = useState(false);
  const set = useAppMutation(api.platform.setPlatformAdmin, {
    success: user.platformAdmin ? "Platform admin revoked" : "Platform admin granted",
  });
  return (
    <>
      <Button
        size="sm"
        variant={user.platformAdmin ? "destructive" : "outline"}
        disabled={set.pending}
        onClick={() => setConfirm(true)}
      >
        {user.platformAdmin ? `Revoke platform admin from ${user.firstName}` : `Grant platform admin to ${user.firstName}`}
      </Button>
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title={user.platformAdmin ? `Revoke platform admin from ${user.firstName}?` : `Grant platform admin to ${user.firstName}?`}
        description="Platform admins can see and moderate every neighbourhood."
        confirmLabel={user.platformAdmin ? "Revoke" : "Grant"}
        destructive={user.platformAdmin}
        onConfirm={async () => {
          await set.run({ userId: user._id, value: !user.platformAdmin });
        }}
      />
    </>
  );
}

export function PlatformAdminsPanel() {
  return (
    <section aria-label="Platform admins" className="flex flex-col gap-3">
      <h2 className="text-lg font-medium">Platform admins</h2>
      <UserSearch label="Find a user" renderActions={(u) => <PlatformAdminToggle user={u} />} />
    </section>
  );
}
