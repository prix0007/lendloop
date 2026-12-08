/**
 * Owner: integration-backend. Pure helper (no registered functions): sanitises free text that
 * originates from outside the app (n8n messages, HTTP errors) before it is stored or shown.
 */
import { LIMITS } from "../lib/validators";

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g;
/** Long opaque runs (API keys, JWTs, signatures). */
const TOKEN = /[A-Za-z0-9_\-+/=.]{32,}/g;
const MAX_INPUT = 4000;

/** Truncates, strips emails and token-like strings, then truncates to `max` characters. */
export function redactText(input: string, max: number = LIMITS.automationDetail.max): string {
  return input.slice(0, MAX_INPUT).replace(EMAIL, "[redacted]").replace(TOKEN, "[redacted]").slice(0, max);
}
