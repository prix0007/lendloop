/**
 * Owners: integration-backend (n8n routes, task 6.4), auth-roles (clerk webhook handler in
 * convex/clerkWebhook.ts, task 2.2). Routes are frozen here; handlers live in their own files.
 */
import { httpRouter } from "convex/server";
import { HTTP_PATHS } from "./lib/contracts";
import { automationEventHandler, overdueLoansHandler, workflowErrorHandler } from "./n8nHttp";
import { clerkWebhookHandler } from "./clerkWebhook";

const http = httpRouter();
http.route({ path: HTTP_PATHS.overdueLoans, method: "GET", handler: overdueLoansHandler });
http.route({ path: HTTP_PATHS.automationEvent, method: "POST", handler: automationEventHandler });
http.route({ path: HTTP_PATHS.workflowError, method: "POST", handler: workflowErrorHandler });
http.route({ path: HTTP_PATHS.clerkWebhook, method: "POST", handler: clerkWebhookHandler });
export default http;
