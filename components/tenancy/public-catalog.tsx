"use client";
/** /n/<slug> public page. null (unknown OR private) renders the same not-found notice. */
import { useAuth, SignInButton } from "@clerk/nextjs";
import { useQuery } from "convex/react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { api } from "@/convex/_generated/api";
import { LoadingList } from "@/components/app/states";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { NeighbourhoodNotFound } from "./not-found-notice";
import { PublicToolItems } from "./public-tool-list";

/** Members get a way in; signed-in non-members are pointed at invites; visitors can sign in. */
function MemberEntry({ slug, name }: { slug: string; name: string }) {
  const memberships = useQuery(api.tenants.myMemberships, {});
  if (memberships === undefined) return <div aria-hidden className="h-11" />;
  const mine = memberships.find((m) => m.slug === slug);
  if (mine?.status === "active") {
    return (
      <Link href={`/n/${slug}/tools`} className={cn(buttonVariants({ size: "lg" }))}>
        Open {name}
        <ArrowRight aria-hidden />
      </Link>
    );
  }
  if (mine?.status === "pending") {
    return <p className="text-sm text-muted-foreground">Your request to join is waiting for an admin.</p>;
  }
  return (
    <Link href="/join" className={cn(buttonVariants({ size: "lg", variant: "outline" }))}>
      Join with an invite
    </Link>
  );
}

function CatalogEntry({ slug, name }: { slug: string; name: string }) {
  const { isLoaded, isSignedIn } = useAuth();
  if (!isLoaded) return <div aria-hidden className="h-11" />;
  if (isSignedIn) return <MemberEntry slug={slug} name={name} />;
  return (
    <SignInButton>
      <button type="button" className={cn(buttonVariants({ size: "lg" }))}>
        Sign in to borrow
      </button>
    </SignInButton>
  );
}

export function PublicCatalog({ slug }: { slug: string }) {
  const catalog = useQuery(api.tenants.publicCatalog, { slug });
  if (catalog === undefined) return <LoadingList rows={3} label="Loading neighbourhood" />;
  if (catalog === null) return <NeighbourhoodNotFound />;
  return (
    <section className="flex flex-col gap-8">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex flex-col gap-2">
          <p className="text-sm font-semibold text-primary">Neighbourhood</p>
          <h1 className="text-3xl font-semibold tracking-tight">{catalog.name}</h1>
          <p className="text-muted-foreground">
            A preview of what neighbours here are sharing. Members can request tools and chat with lenders.
          </p>
        </div>
        <CatalogEntry slug={slug} name={catalog.name} />
      </header>
      <PublicToolItems tools={catalog.tools} />
    </section>
  );
}
