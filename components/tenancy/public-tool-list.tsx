"use client";
/** Read-only list of public tools: exactly {name, category} per item (spec public-catalog). */
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { PublicTool } from "@/convex/lib/views";
import { EmptyState, LoadingList } from "@/components/app/states";
import { CATEGORY_LABEL } from "@/components/app/badges";
import { CategoryIcon } from "@/components/app/category-icon";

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
    <ul aria-label="Available tools" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {tools.map((tool, i) => (
        <li
          key={`${i}-${tool.name}`}
          className="flex items-center gap-3 rounded-lg border bg-card p-4 transition-shadow duration-150 hover:shadow-card"
        >
          <CategoryIcon category={tool.category} />
          {/* Rendered as text only; never as HTML. */}
          <div className="flex min-w-0 flex-col">
            <span className="truncate font-semibold">{tool.name}</span>
            <span className="text-[13px] text-muted-foreground">{CATEGORY_LABEL[tool.category] ?? tool.category}</span>
          </div>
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
