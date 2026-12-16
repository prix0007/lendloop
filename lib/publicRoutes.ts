/**
 * Routes reachable without a Clerk session (proxy.ts). Everything else is protected.
 * Kept in its own module so tests can exercise the matcher without loading the proxy.
 */
export const PUBLIC_ROUTES = ["/", "/n/:slug", "/sign-in(.*)", "/sign-up(.*)", "/privacy", "/terms"];
