"use client";
/**
 * Platform-admin oversight (SOC 2 CC7.2). When a platform admin opens a neighbourhood they are not
 * a member of, the server only answers tenant queries while an oversight grant exists, and that
 * grant is created by `platform.recordOversight` (which also writes the audit row). TenantGate
 * mounts this once per tenant visit, so every page under /n/<slug> is covered. Children (and so all
 * their queries) are not mounted until the mutation has resolved; the grant is renewed before it
 * expires (it lasts one hour server-side).
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useAppMutation } from "./use-app-mutation";
import { ErrorState, LoadingList } from "./states";

/** Renew well inside the one-hour grant. */
const RENEW_MS = 30 * 60 * 1000;

export function OversightRecorder({ tenantId, children }: { tenantId: Id<"tenants">; children: ReactNode }) {
  const { run } = useAppMutation(api.platform.recordOversight);
  const runRef = useRef(run);
  useEffect(() => {
    runRef.current = run;
  }, [run]);
  const [state, setState] = useState<"recording" | "ready" | "failed">("recording");

  useEffect(() => {
    let cancelled = false;
    const record = async (first: boolean) => {
      const result = await runRef.current({ tenantId });
      if (cancelled) return;
      if (result === undefined) {
        if (first) setState("failed");
      } else if (first) {
        setState("ready");
      }
    };
    void record(true);
    const timer = setInterval(() => void record(false), RENEW_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [tenantId]);

  if (state === "failed") return <ErrorState message="Could not record platform oversight access." />;
  if (state === "recording") return <LoadingList rows={2} label="Recording oversight access" />;
  return <>{children}</>;
}
