"use client";
/** /n/<slug> public page. null (unknown OR private) renders the same not-found notice. */
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { LoadingList } from "@/components/app/states";
import { NeighbourhoodNotFound } from "./not-found-notice";
import { PublicToolItems } from "./public-tool-list";

export function PublicCatalog({ slug }: { slug: string }) {
  const catalog = useQuery(api.tenants.publicCatalog, { slug });
  if (catalog === undefined) return <LoadingList rows={3} label="Loading neighbourhood" />;
  if (catalog === null) return <NeighbourhoodNotFound />;
  return (
    <section className="flex flex-col gap-6">
      <h1 className="text-3xl font-semibold">{catalog.name}</h1>
      <PublicToolItems tools={catalog.tools} />
    </section>
  );
}
