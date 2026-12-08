"use client";
/**
 * FROZEN (Wave 0). Lazy user provisioning (spec access-control "User record provisioning"):
 * once per session after Convex auth is ready, call users.ensure (idempotent).
 */
import { useConvexAuth, useMutation } from "convex/react";
import { useEffect, useRef } from "react";
import { api } from "@/convex/_generated/api";

export function EnsureUser() {
  const { isAuthenticated } = useConvexAuth();
  const ensure = useMutation(api.users.ensure);
  const done = useRef(false);
  useEffect(() => {
    if (!isAuthenticated || done.current) return;
    done.current = true;
    ensure({}).catch(() => {
      done.current = false; // retry on next auth change
    });
  }, [isAuthenticated, ensure]);
  return null;
}
