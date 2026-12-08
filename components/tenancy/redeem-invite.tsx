"use client";
/** /join/[token]: redeems once on mount; shows success, pending or a generic invalid state. */
import { useConvexAuth } from "convex/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/convex/_generated/api";
import { useAppMutation } from "@/components/app/use-app-mutation";
import { LoadingList } from "@/components/app/states";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type Outcome = "redeeming" | "pending" | "invalid";

export function RedeemInvite({ token }: { token: string }) {
  const { isAuthenticated, isLoading } = useConvexAuth();
  const router = useRouter();
  const { run } = useAppMutation(api.invites.redeem);
  const [outcome, setOutcome] = useState<Outcome>("redeeming");
  const started = useRef(false);

  const redeem = useCallback(async () => {
    setOutcome("redeeming");
    const result = await run({ token });
    if (!result || result.status === "invalid") return setOutcome("invalid");
    if (result.status === "pending") return setOutcome("pending");
    router.replace(`/n/${result.tenantSlug}/tools`);
  }, [run, token, router]);

  useEffect(() => {
    if (!isAuthenticated || started.current) return;
    started.current = true;
    void redeem();
  }, [isAuthenticated, redeem]);

  if (isLoading || (isAuthenticated && outcome === "redeeming")) {
    return <LoadingList rows={2} label="Joining neighbourhood" />;
  }
  if (!isAuthenticated) {
    return (
      <div role="alert" className="flex flex-col gap-3 text-center">
        <p>Please sign in to use this invite.</p>
        <Link href="/sign-in" className={cn(buttonVariants(), "self-center")}>
          Sign in
        </Link>
      </div>
    );
  }
  if (outcome === "pending") {
    return (
      <div role="status" className="flex flex-col gap-3 text-center">
        <h1 className="text-xl font-semibold">Request sent</h1>
        <p className="text-sm text-muted-foreground">
          An administrator needs to approve your membership. You&apos;ll see the neighbourhood once they do.
        </p>
        <Link href="/join" className={cn(buttonVariants({ variant: "outline" }), "self-center")}>
          Back
        </Link>
      </div>
    );
  }
  // Generic on purpose: never say which neighbourhood the invite was for or why it failed.
  return (
    <div role="alert" className="flex flex-col gap-3 text-center">
      <h1 className="text-xl font-semibold">Invite not valid</h1>
      <p className="text-sm text-muted-foreground">
        This invite link isn&apos;t valid any more. Ask a neighbourhood admin for a new one.
      </p>
      <Link href="/join" className={cn(buttonVariants({ variant: "outline" }), "self-center")}>
        Back
      </Link>
    </div>
  );
}
