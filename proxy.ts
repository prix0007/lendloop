/**
 * Route protection (design D11; Next 16 renamed middleware → proxy) and the per-request
 * Content-Security-Policy nonce (SOC 2 CC6.6).
 * Public: landing, the public catalog page /n/<slug> (exact, one segment), sign-in/up.
 * Everything else requires a Clerk session. This is defence in depth only: every Convex
 * function authorizes on its own (lib/auth.ts), so a proxy bypass never exposes data.
 */
import { NextResponse } from "next/server";
import { clerkMiddleware, createRouteMatcher } from "@clerk/nextjs/server";
import { buildCsp, generateNonce } from "@/lib/csp";
import { PUBLIC_ROUTES } from "@/lib/publicRoutes";

const isPublic = createRouteMatcher(PUBLIC_ROUTES);

export const proxy = clerkMiddleware(async (auth, req) => {
  if (!isPublic(req)) await auth.protect();

  // Fresh nonce per request: Next.js parses it from the request CSP header during rendering and
  // applies it to framework scripts; Clerk reads it the same way for its script tags.
  const nonce = generateNonce();
  const csp = buildCsp(nonce);
  const requestHeaders = new Headers(req.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);
  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("Content-Security-Policy", csp);
  return response;
});

export const config = {
  matcher: [
    // Skip Next internals and static files unless in search params.
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    "/(api|trpc)(.*)",
  ],
};
