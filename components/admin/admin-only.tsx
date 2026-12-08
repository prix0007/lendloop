"use client";
/**
 * Wraps admin pages: shows a not-authorised message to non-admins WITHOUT mounting children (so no
 * admin query runs), and turns FORBIDDEN/NOT_FOUND thrown by
 * a child query into a friendly message instead of a crash.
 */
import { Component, type ReactNode } from "react";
import { readAppError } from "@/convex/lib/errors";
import { ErrorState } from "@/components/app/states";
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

export function AdminOnly({ children }: { children: ReactNode }) {
  const { isAdmin } = useTenant();
  if (!isAdmin) return <ErrorState message="You are not authorised to view this page." />;
  return (
    <QueryBoundary>
      {children}
    </QueryBoundary>
  );
}
