"use client";
/** Read-only list of public tools: exactly {name, category} per item (spec public-catalog). */
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { PublicTool } from "@/convex/lib/views";
import { EmptyState, LoadingList } from "@/components/app/states";
import { Badge } from "@/components/ui/badge";

export function PublicToolItems({ tools }: { tools: PublicTool[] }) {
  if (tools.length === 0) {
    return (
      <EmptyState
        title="No tools available right now"
        description="Check back soon, or sign in to list a tool of your own."
      />
    );
  }
  return (
    <ul aria-label="Available tools" className="grid gap-3 sm:grid-cols-2">
      {tools.map((tool, i) => (
        <li key={`${i}-${tool.name}`} className="flex items-center justify-between gap-2 rounded-lg border p-4">
          {/* Rendered as text only; never as HTML. */}
          <span className="font-medium">{tool.name}</span>
          <Badge variant="secondary">{tool.category}</Badge>
        </li>
      ))}
    </ul>
  );
}

/** Landing page list: available tools of every neighbourhood with the public catalog on. */
export function LandingToolList() {
  const tools = useQuery(api.tenants.listPublicTools);
  if (tools === undefined) return <LoadingList rows={3} label="Loading available tools" />;
  return <PublicToolItems tools={tools} />;
}
