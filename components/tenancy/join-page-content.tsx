"use client";
/** /join: explains how to join with an invite; lists the user's memberships (no tenant data). */
import { useConvexAuth, useQuery } from "convex/react";
import Link from "next/link";
import { api } from "@/convex/_generated/api";
import { LoadingList } from "@/components/app/states";

export function JoinPageContent() {
  const { isAuthenticated, isLoading } = useConvexAuth();
  const memberships = useQuery(api.tenants.myMemberships, isAuthenticated ? {} : "skip");

  if (isLoading || (isAuthenticated && memberships === undefined)) {
    return <LoadingList rows={2} label="Loading" />;
  }
  const active = (memberships ?? []).filter((m) => m.status === "active");
  const pending = (memberships ?? []).filter((m) => m.status === "pending");

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold">Join a neighbourhood</h1>
        <p className="text-sm text-muted-foreground">
          LendLoop works inside neighbourhoods. To join one, open the invite link a neighbourhood admin shared with
          you. Ask an admin if you don&apos;t have one.
        </p>
      </header>
      {active.length > 0 ? (
        <section aria-labelledby="your-n" className="flex flex-col gap-2">
          <h2 id="your-n" className="font-medium">
            Your neighbourhoods
          </h2>
          <ul className="flex flex-col gap-2">
            {active.map((m) => (
              <li key={m.tenantId}>
                <Link href={`/n/${m.slug}/tools`} className="underline underline-offset-4">
                  {m.name}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {pending.length > 0 ? (
        <section aria-labelledby="pending-n" className="flex flex-col gap-2">
          <h2 id="pending-n" className="font-medium">
            Waiting for approval
          </h2>
          <ul className="flex flex-col gap-1 text-sm text-muted-foreground">
            {pending.map((m) => (
              <li key={m.tenantId}>{m.name}</li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
