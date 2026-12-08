/**
 * FROZEN CONTRACT (Wave 0). Uniform error contract — spec access-control "Uniform error contract".
 * Always throw via these helpers; never throw raw strings from public functions.
 * Messages MUST NOT contain secrets or other users' data.
 */
import { ConvexError, type GenericValidator, type Infer } from "convex/values";

export const ERROR_CODES = [
  "UNAUTHENTICATED",
  "FORBIDDEN",
  "NOT_FOUND",
  "INVALID_INPUT",
  "CONFLICT",
  "RATE_LIMITED",
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];
export type AppErrorData = { code: ErrorCode; message: string; field?: string };

export function appError(code: ErrorCode, message: string, field?: string): ConvexError<AppErrorData> {
  return new ConvexError<AppErrorData>(field ? { code, message, field } : { code, message });
}

export const unauthenticated = () => appError("UNAUTHENTICATED", "Sign in required");
export const forbidden = (message = "You don't have permission to do that") => appError("FORBIDDEN", message);
/** Use for missing AND foreign/invisible resources alike (non-disclosure). */
export const notFound = (what = "Resource") => appError("NOT_FOUND", `${what} not found`);
export const invalidInput = (field: string, message: string) => appError("INVALID_INPUT", message, field);
export const conflict = (message: string) => appError("CONFLICT", message);
export const rateLimited = (message = "Too many requests, try again later") => appError("RATE_LIMITED", message);

/** Wave 0 stub marker. Group 16.2 greps for this: none may remain after integration. */
export function notImplemented(name: string): never {
  throw new Error(`NOT_IMPLEMENTED: ${name}`);
}

/**
 * Wave 0 stub that keeps the function's client-facing return type = Infer<returns validator>
 * (Convex infers client types from the handler, so a bare `never` would erase the contract).
 */
export function notImplementedAs<V extends GenericValidator>(_returns: V, name: string): Infer<V> {
  throw new Error(`NOT_IMPLEMENTED: ${name}`);
}

/** Client helper: extract our error shape from anything thrown by a Convex call. */
export function readAppError(err: unknown): AppErrorData | null {
  if (err instanceof ConvexError && err.data && typeof err.data === "object" && "code" in err.data) {
    return err.data as AppErrorData;
  }
  return null;
}
