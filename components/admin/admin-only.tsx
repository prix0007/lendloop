"use client";
/**
 * Wraps admin pages: shows a not-authorised message to non-admins WITHOUT mounting children (so no
 * admin query runs), records platform-admin oversight once, and turns FORBIDDEN/NOT_FOUND thrown by
 * a child query into a friendly message instead of a crash.
 */
import { Component, useEffect, useRef, type ReactNode } from "react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { readAppError } from "@/convex/lib/errors";
import { ErrorState } from "@/components/app/states";
import { useAppMutation } from "@/components/app/use-app-mutation";
import { useTenant } from "@/components/app/tenant-context";

export function describeQueryError(error: unknown): string {
  const app = readAppError(error);
  if (app?.code === "FORBIDDEN") return "You are not authorised to view this page.";
  if (app?.code === "NOT_FOUND") return "This resource was not found.";
  return "Something went wrong loading this page.";
}

export class QueryBoundary extends Component<{ children: ReactNode }, { error: unknown; failed: boolean }> {
  state = { error: null as unknown, failed: false };
  static getDerivedStateFromError(error: unknown) {
    return { error, failed: true };
  }
  render() {
    if (this.state.failed) {
      return (
        <ErrorState
          message={describeQueryError(this.state.error)}
          retry={() => this.setState({ error: null, failed: false })}
        />
      );
    }
    return this.props.children;
  }
}

function OversightRecorder({ tenantId }: { tenantId: Id<"tenants"> }) {
  const { run } = useAppMutation(api.platform.recordOversight);
  const done = useRef(false);
  useEffect(() => {
    if (done.current) return;
    done.current = true;
    void run({ tenantId });
  }, [run, tenantId]);
  return null;
}

export function AdminOnly({ children }: { children: ReactNode }) {
  const { isAdmin, oversight, tenantId } = useTenant();
  if (!isAdmin) return <ErrorState message="You are not authorised to view this page." />;
  return (
    <QueryBoundary>
      {oversight ? <OversightRecorder tenantId={tenantId} /> : null}
      {children}
    </QueryBoundary>
  );
}
