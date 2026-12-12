/**
 * Declared access policy for every public function (specs: access-control, role-management,
 * tenancy). The matrix asserts the backend enforces exactly this table.
 *
 *  anonymous        callable without identity (public catalog)
 *  optionalAuth     identity optional; result is null/empty without one (never leaks)
 *  identity         needs a Clerk identity only (no tenant)
 *  member           tenant-scoped: active member (or platform admin in oversight)
 *  tenantAdmin      tenant-scoped: tenant admin or platform admin; plain member -> FORBIDDEN
 *  platform         platform admin only; everyone else -> FORBIDDEN
 *  adminOrPlatform  tenantId optional: given -> tenantAdmin rules, omitted -> platform rules
 */
export type Tier = "anonymous" | "optionalAuth" | "identity" | "member" | "tenantAdmin" | "platform" | "adminOrPlatform";

export const POLICY: Record<string, Tier> = {
  "admin:auditLog": "adminOrPlatform",
  "admin:listFailedAutomation": "adminOrPlatform",
  "admin:listLoans": "tenantAdmin",
  "admin:removeListing": "tenantAdmin",
  "admin:requeueOutbox": "tenantAdmin",
  "admin:resolveOrphanedLoan": "tenantAdmin",

  "chat:block": "member",
  "chat:deleteOwn": "member",
  "chat:hide": "tenantAdmin",
  "chat:listConversations": "member",
  "chat:listReported": "tenantAdmin",
  "chat:markRead": "member",
  "chat:messages": "member",
  "chat:openDm": "member",
  "chat:report": "member",
  "chat:send": "member",
  "chat:unblock": "member",
  "chat:unreadTotal": "member",

  "dashboard:platform": "platform",
  "dashboard:tenant": "tenantAdmin",

  "invites:create": "tenantAdmin",
  "invites:list": "tenantAdmin",
  "invites:redeem": "identity",
  "invites:revoke": "tenantAdmin",

  "loans:activity": "member",
  "loans:approve": "member",
  "loans:cancel": "member",
  "loans:decline": "member",
  "loans:incomingPendingCount": "member",
  "loans:listIncoming": "member",
  "loans:listMyRequests": "member",
  "loans:markReturned": "member",
  "loans:request": "member",

  "members:approve": "tenantAdmin",
  "members:directory": "member",
  "members:leave": "member",
  "members:list": "tenantAdmin",
  "members:reject": "tenantAdmin",
  "members:remove": "tenantAdmin",
  "members:setRole": "tenantAdmin",
  "members:setTrustedLender": "tenantAdmin",

  "tenantRequests:approve": "platform",
  "tenantRequests:listMine": "identity",
  "tenantRequests:listPending": "platform",
  "tenantRequests:pendingCount": "platform",
  "tenantRequests:reject": "platform",
  "tenantRequests:submit": "identity",
  "tenantRequests:withdraw": "identity",

  "platform:assignTenantAdmin": "platform",
  "platform:listTenants": "platform",
  "platform:recordOversight": "platform",
  "platform:searchUsers": "platform",
  "platform:setPlatformAdmin": "platform",

  "tenants:bySlug": "optionalAuth",
  "tenants:create": "platform",
  "tenants:listPublicTools": "anonymous",
  "tenants:myMemberships": "identity",
  "tenants:publicCatalog": "anonymous",
  "tenants:rename": "platform",
  // Spec public-catalog: the setting belongs to the neighbourhood; its admins manage it.
  "tenants:setActiveTenant": "member",
  "tenants:setPublicCatalog": "platform", // task 3.1: create/rename/setPublicCatalog are platform-admin only

  "tools:create": "member",
  "tools:list": "member",
  "tools:listMine": "member",
  "tools:remove": "member",
  "tools:update": "member",

  "users:completeTour": "identity",
  "users:ensure": "identity",
  "users:me": "optionalAuth",
};
