"use client";
/** Nav cue on "Incoming": how many requests on your tools still need a decision. */
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { CountBadge } from "@/components/app/count-badge";

export function IncomingBadge({ tenantId }: { tenantId: Id<"tenants"> }) {
  const count = useQuery(api.loans.incomingPendingCount, { tenantId });
  return (
    <CountBadge
      count={count}
      noun={(label) => `${label} ${label === "1" ? "request" : "requests"} waiting for your decision`}
    />
  );
}
