/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as admin from "../admin.js";
import type * as automation from "../automation.js";
import type * as chat from "../chat.js";
import type * as clerkWebhook from "../clerkWebhook.js";
import type * as crons from "../crons.js";
import type * as dashboard from "../dashboard.js";
import type * as http from "../http.js";
import type * as invites from "../invites.js";
import type * as lib_audit from "../lib/audit.js";
import type * as lib_auth from "../lib/auth.js";
import type * as lib_contracts from "../lib/contracts.js";
import type * as lib_counters from "../lib/counters.js";
import type * as lib_dates from "../lib/dates.js";
import type * as lib_errors from "../lib/errors.js";
import type * as lib_functions from "../lib/functions.js";
import type * as lib_helpers from "../lib/helpers.js";
import type * as lib_hmac from "../lib/hmac.js";
import type * as lib_rateLimits from "../lib/rateLimits.js";
import type * as lib_validators from "../lib/validators.js";
import type * as lib_views from "../lib/views.js";
import type * as loans from "../loans.js";
import type * as members from "../members.js";
import type * as model_adminAudit from "../model/adminAudit.js";
import type * as model_adminAutomation from "../model/adminAutomation.js";
import type * as model_adminLoans from "../model/adminLoans.js";
import type * as model_adminTools from "../model/adminTools.js";
import type * as model_automationText from "../model/automationText.js";
import type * as model_chatThreads from "../model/chatThreads.js";
import type * as model_loanEvents from "../model/loanEvents.js";
import type * as model_loanLifecycle from "../model/loanLifecycle.js";
import type * as model_loanViews from "../model/loanViews.js";
import type * as model_membership from "../model/membership.js";
import type * as model_tenantCreation from "../model/tenantCreation.js";
import type * as model_toolLifecycle from "../model/toolLifecycle.js";
import type * as n8nHttp from "../n8nHttp.js";
import type * as outbox from "../outbox.js";
import type * as platform from "../platform.js";
import type * as seed from "../seed.js";
import type * as tenantRequests from "../tenantRequests.js";
import type * as tenants from "../tenants.js";
import type * as tools from "../tools.js";
import type * as users from "../users.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  admin: typeof admin;
  automation: typeof automation;
  chat: typeof chat;
  clerkWebhook: typeof clerkWebhook;
  crons: typeof crons;
  dashboard: typeof dashboard;
  http: typeof http;
  invites: typeof invites;
  "lib/audit": typeof lib_audit;
  "lib/auth": typeof lib_auth;
  "lib/contracts": typeof lib_contracts;
  "lib/counters": typeof lib_counters;
  "lib/dates": typeof lib_dates;
  "lib/errors": typeof lib_errors;
  "lib/functions": typeof lib_functions;
  "lib/helpers": typeof lib_helpers;
  "lib/hmac": typeof lib_hmac;
  "lib/rateLimits": typeof lib_rateLimits;
  "lib/validators": typeof lib_validators;
  "lib/views": typeof lib_views;
  loans: typeof loans;
  members: typeof members;
  "model/adminAudit": typeof model_adminAudit;
  "model/adminAutomation": typeof model_adminAutomation;
  "model/adminLoans": typeof model_adminLoans;
  "model/adminTools": typeof model_adminTools;
  "model/automationText": typeof model_automationText;
  "model/chatThreads": typeof model_chatThreads;
  "model/loanEvents": typeof model_loanEvents;
  "model/loanLifecycle": typeof model_loanLifecycle;
  "model/loanViews": typeof model_loanViews;
  "model/membership": typeof model_membership;
  "model/tenantCreation": typeof model_tenantCreation;
  "model/toolLifecycle": typeof model_toolLifecycle;
  n8nHttp: typeof n8nHttp;
  outbox: typeof outbox;
  platform: typeof platform;
  seed: typeof seed;
  tenantRequests: typeof tenantRequests;
  tenants: typeof tenants;
  tools: typeof tools;
  users: typeof users;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {
  rateLimiter: import("@convex-dev/rate-limiter/_generated/component.js").ComponentApi<"rateLimiter">;
  loansByStatus: import("@convex-dev/aggregate/_generated/component.js").ComponentApi<"loansByStatus">;
  activeTools: import("@convex-dev/aggregate/_generated/component.js").ComponentApi<"activeTools">;
  membershipsByStatus: import("@convex-dev/aggregate/_generated/component.js").ComponentApi<"membershipsByStatus">;
  outboxByStatus: import("@convex-dev/aggregate/_generated/component.js").ComponentApi<"outboxByStatus">;
};
