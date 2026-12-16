/** Route protection matrix (CC8.1): which paths are public vs require a Clerk session. */
import { describe, expect, it } from "vitest";
import { createRouteMatcher } from "@clerk/nextjs/server";
import { NextRequest } from "next/server";
import { PUBLIC_ROUTES } from "../../lib/publicRoutes";

const isPublic = createRouteMatcher(PUBLIC_ROUTES);
const match = (path: string) => isPublic(new NextRequest(`http://localhost${path}`));

describe("proxy public routes", () => {
  it.each(["/", "/n/oak", "/sign-in", "/sign-in/factor-one", "/sign-up", "/sign-up/x", "/privacy", "/terms"])("%s is public", (path) => {
    expect(match(path)).toBe(true);
  });

  it.each(["/n/oak/tools", "/n/oak/admin", "/n/oak/chat", "/n/oak/anything", "/platform", "/join/tok", "/api/x", "/join", "/privacy/x", "/terms/x"])(
    "%s requires a session",
    (path) => {
      expect(match(path)).toBe(false);
    },
  );
});
