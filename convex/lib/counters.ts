/**
 * FROZEN CONTRACT (Wave 0). Dashboard counters — design D18, spec admin-dashboard.
 * Counters are maintained AUTOMATICALLY by triggers: every mutation built with
 * `mutation`/`internalMutation` from ./functions wraps ctx.db, so any insert/patch/replace/delete
 * on these tables updates the aggregates in the same transaction. Never write these tables
 * from a raw `_generated/server` mutation (lint rule enforces this).
 * Agent `dashboard-backend` owns: the rebuild routine + recount property test (task 8.1).
 */
import { TableAggregate } from "@convex-dev/aggregate";
import { Triggers } from "convex-helpers/server/triggers";
import { components } from "../_generated/api";
import type { DataModel, Id } from "../_generated/dataModel";

/** loans: namespace tenant, key status → count per [tenant, status]. */
export const loansByStatus = new TableAggregate<{
  Namespace: Id<"tenants">;
  Key: string;
  DataModel: DataModel;
  TableName: "loans";
}>(components.loansByStatus, {
  name: "loansByStatus",
  namespace: (doc) => doc.tenantId,
  sortKey: (doc) => doc.status,
});

/** tools: namespace tenant, key isActive → count active listings. */
export const activeTools = new TableAggregate<{
  Namespace: Id<"tenants">;
  Key: boolean;
  DataModel: DataModel;
  TableName: "tools";
}>(components.activeTools, {
  name: "activeTools",
  namespace: (doc) => doc.tenantId,
  sortKey: (doc) => doc.isActive,
});

/** memberships: namespace tenant, key status. */
export const membershipsByStatus = new TableAggregate<{
  Namespace: Id<"tenants">;
  Key: string;
  DataModel: DataModel;
  TableName: "memberships";
}>(components.membershipsByStatus, {
  name: "membershipsByStatus",
  namespace: (doc) => doc.tenantId,
  sortKey: (doc) => doc.status,
});

/** outbox: namespace tenant, key status (failed deliveries figure). */
export const outboxByStatus = new TableAggregate<{
  Namespace: Id<"tenants">;
  Key: string;
  DataModel: DataModel;
  TableName: "outbox";
}>(components.outboxByStatus, {
  name: "outboxByStatus",
  namespace: (doc) => doc.tenantId,
  sortKey: (doc) => doc.status,
});

export const triggers = new Triggers<DataModel>();
triggers.register("loans", loansByStatus.trigger());
triggers.register("tools", activeTools.trigger());
triggers.register("memberships", membershipsByStatus.trigger());
triggers.register("outbox", outboxByStatus.trigger());
