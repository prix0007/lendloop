"use client";
/** Neighbourhood switcher (task 10.2). Props are frozen by docs/CONTRACTS.md. Also hosts "Leave". */
import { useQuery } from "convex/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "@/convex/_generated/api";
import type { MyMembership } from "@/convex/lib/views";
import { useAppMutation } from "@/components/app/use-app-mutation";
import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

const LEAVE_OPTS = { success: "You left the neighbourhood" };

export function NeighbourhoodSwitcher({ currentSlug }: { currentSlug: string }) {
  const router = useRouter();
  const memberships = useQuery(api.tenants.myMemberships);
  const setActive = useAppMutation(api.tenants.setActiveTenant);
  const leave = useAppMutation(api.members.leave, LEAVE_OPTS);
  const [confirmLeave, setConfirmLeave] = useState(false);

  if (memberships === undefined) return null;
  const active = memberships.filter((m) => m.status === "active");
  const pending = memberships.filter((m) => m.status === "pending");
  const current = active.find((m) => m.slug === currentSlug);

  async function switchTo(m: MyMembership) {
    if (m.slug === currentSlug) return;
    const res = await setActive.run({ tenantId: m.tenantId });
    if (res !== undefined) router.push(`/n/${m.slug}/tools`);
  }

  async function doLeave() {
    if (!current) return;
    const res = await leave.run({ tenantId: current.tenantId });
    if (res !== undefined) router.replace("/join");
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button variant="outline" size="sm" aria-label="Switch neighbourhood" />}>
          Neighbourhoods
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-56">
          <DropdownMenuGroup>
            <DropdownMenuLabel>Your neighbourhoods</DropdownMenuLabel>
            {active.map((m) => (
              <DropdownMenuItem key={m.tenantId} onClick={() => void switchTo(m)}>
                {m.name}
                {m.slug === currentSlug ? " (current)" : ""}
              </DropdownMenuItem>
            ))}
          </DropdownMenuGroup>
          {pending.length > 0 ? (
            <DropdownMenuGroup>
              <DropdownMenuSeparator />
              <DropdownMenuLabel>Waiting for approval</DropdownMenuLabel>
              {pending.map((m) => (
                <DropdownMenuItem key={m.tenantId} disabled>
                  {m.name}
                </DropdownMenuItem>
              ))}
            </DropdownMenuGroup>
          ) : null}
          <DropdownMenuSeparator />
          <DropdownMenuItem render={<Link href="/join" />}>Join another neighbourhood</DropdownMenuItem>
          {current ? (
            <DropdownMenuItem variant="destructive" onClick={() => setConfirmLeave(true)}>
              Leave neighbourhood
            </DropdownMenuItem>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
      <ConfirmDialog
        open={confirmLeave}
        onOpenChange={setConfirmLeave}
        title={`Leave ${current?.name ?? "this neighbourhood"}?`}
        description="Your listings will be deactivated and your pending requests cancelled. Approved loans must still be resolved."
        confirmLabel="Leave"
        destructive
        onConfirm={doLeave}
      />
    </>
  );
}
