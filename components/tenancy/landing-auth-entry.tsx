"use client";
/** Landing call to action: sign-in button for anonymous visitors, "Open LendLoop" for signed-in ones. */
import { useAuth, SignInButton } from "@clerk/nextjs";
import { useQuery } from "convex/react";
import Link from "next/link";
import { api } from "@/convex/_generated/api";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

function OpenApp() {
  const me = useQuery(api.users.me);
  // Last active neighbourhood's tools page, or the join page when there is none (or not provisioned yet).
  const href = me?.lastTenantSlug ? `/n/${me.lastTenantSlug}/tools` : "/join";
  return (
    <Link href={href} className={cn(buttonVariants({ size: "lg" }))}>
      Open LendLoop
    </Link>
  );
}

export function LandingAuthEntry() {
  const { isLoaded, isSignedIn } = useAuth();
  if (!isLoaded) return <div aria-hidden className="h-9" />;
  if (isSignedIn) return <OpenApp />;
  return (
    <SignInButton>
      <button type="button" className={cn(buttonVariants({ size: "lg" }))}>
        Sign in to lend or borrow
      </button>
    </SignInButton>
  );
}
