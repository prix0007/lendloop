/**
 * FROZEN (Wave 0). Route protection (design D11; Next 16 renamed middleware → proxy).
 * Public: landing, the public catalog page /n/<slug> (exact, one segment), sign-in/up.
 * Everything else requires a Clerk session. This is defence in depth only: every Convex
 * function authorizes on its own (lib/auth.ts), so a proxy bypass never exposes data.
 */
import { clerkMiddleware, createRouteMatcher } from "@clerk/nextjs/server";

const isPublic = createRouteMatcher(["/", "/n/:slug", "/sign-in(.*)", "/sign-up(.*)"]);

export const proxy = clerkMiddleware(async (auth, req) => {
  if (!isPublic(req)) await auth.protect();
});

export const config = {
  matcher: [
    // Skip Next internals and static files unless in search params.
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    "/(api|trpc)(.*)",
  ],
};
