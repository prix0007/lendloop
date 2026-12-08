"use client";
/**
 * Platform admin gate (task 12.4). Non-platform-admins see only a not-authorised message and NO
 * platform query is ever mounted for them; FORBIDDEN from a child query is also caught.
 */
import { useConvexAuth, useQuery } from "convex/react";
import type { ReactNode } from "react";
import { api } from "@/convex/_generated/api";
import { QueryBoundary } from "@/components/admin/admin-only";
import { ErrorState, LoadingList } from "@/components/app/states";

export function PlatformGate({ children }: { children: ReactNode }) {
  const { isAuthenticated, isLoading } = useConvexAuth();
  const me = useQuery(api.users.me, isAuthenticated ? {} : "skip");
  if (isLoading || (isAuthenticated && me === undefined)) return <LoadingList rows={3} label="Loading platform" />;
  if (!me || !me.platformAdmin) {
    return <ErrorState message="You are not authorised to view this page." />;
  }
  return <QueryBoundary>{children}</QueryBoundary>;
}
