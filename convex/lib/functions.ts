/**
 * FROZEN CONTRACT (Wave 0). The ONLY function builders app code may use.
 * Mutations are wrapped so aggregate triggers (lib/counters.ts) run on every write.
 * Import from "./lib/functions" (or "../lib/functions"), never mutation/internalMutation
 * from "_generated/server" — enforced by eslint no-restricted-imports.
 */
import {
  mutation as rawMutation,
  internalMutation as rawInternalMutation,
  query,
  internalQuery,
  action,
  internalAction,
  httpAction,
} from "../_generated/server";
import { customCtx, customMutation } from "convex-helpers/server/customFunctions";
import { triggers } from "./counters";

export const mutation = customMutation(rawMutation, customCtx(triggers.wrapDB));
export const internalMutation = customMutation(rawInternalMutation, customCtx(triggers.wrapDB));
export { query, internalQuery, action, internalAction, httpAction };
