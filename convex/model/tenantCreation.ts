/**
 * Neighbourhood creation rules shared by tenants.create (platform admin) and
 * tenantRequests.approve (change add-neighbourhood-requests, design R1), so validation,
 * the unique slug, the channel and the audit entry cannot drift apart.
 */
import type { MutationCtx, QueryCtx } from "../_generated/server";
import type { Id } from "../_generated/dataModel";
import { conflict, invalidInput } from "../lib/errors";
import { writeAudit } from "../lib/audit";
import { ensureChannel } from "../lib/helpers";
import { LIMITS } from "../lib/validators";

export function normalizeTenantName(raw: string): string {
  const name = raw.trim();
  if (name.length < LIMITS.tenantName.min || name.length > LIMITS.tenantName.max) {
    throw invalidInput("name", `Name must be ${LIMITS.tenantName.min}-${LIMITS.tenantName.max} characters`);
  }
  return name;
}

export function isValidTenantSlug(slug: string): boolean {
  return (
    slug.length >= LIMITS.tenantSlug.min &&
    slug.length <= LIMITS.tenantSlug.max &&
    LIMITS.tenantSlug.pattern.test(slug)
  );
}

/** Trims and validates; throws INVALID_INPUT with the shared message. */
export function normalizeTenantSlug(raw: string): string {
  const slug = raw.trim();
  if (!isValidTenantSlug(slug)) {
    throw invalidInput(
      "slug",
      `Slug must be ${LIMITS.tenantSlug.min}-${LIMITS.tenantSlug.max} characters: lowercase letters, digits and hyphens`,
    );
  }
  return slug;
}

export async function tenantSlugTaken(ctx: QueryCtx, slug: string): Promise<boolean> {
  const existing = await ctx.db
    .query("tenants")
    .withIndex("by_slug", (q) => q.eq("slug", slug))
    .first();
  return existing !== null;
}

/** Inserts the tenant and its channel and audits tenant.created. Caller has authorised and validated. */
export async function createTenantRecord(
  ctx: MutationCtx,
  args: { slug: string; name: string; publicCatalog: boolean; actorId: Id<"users">; source?: string },
): Promise<Id<"tenants">> {
  if (await tenantSlugTaken(ctx, args.slug)) throw conflict("That slug is already in use");
  const tenantId = await ctx.db.insert("tenants", {
    slug: args.slug,
    name: args.name,
    publicCatalog: args.publicCatalog,
    createdAt: Date.now(),
  });
  await ensureChannel(ctx, tenantId);
  await writeAudit(ctx, {
    tenantId,
    actorId: args.actorId,
    action: "tenant.created",
    targetType: "tenant",
    targetId: tenantId,
    metadata: { slug: args.slug, publicCatalog: args.publicCatalog, ...(args.source ? { source: args.source } : {}) },
  });
  return tenantId;
}
