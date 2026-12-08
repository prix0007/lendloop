"use client";
import { useQuery } from "convex/react";
import { useState } from "react";
import { CATEGORY_LABEL } from "@/components/app/badges";
import { EmptyState, LoadingList } from "@/components/app/states";
import { useTenant } from "@/components/app/tenant-context";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import type { Category } from "@/convex/lib/validators";
import { NativeSelect } from "./native-select";
import { RequestDialog } from "./request-dialog";
import { ToolCardView } from "./tool-card";

const CATEGORIES = Object.keys(CATEGORY_LABEL) as Category[];

export function ToolBrowser() {
  const { tenantId } = useTenant();
  const [category, setCategory] = useState<Category | "all">("all");
  const [requesting, setRequesting] = useState<{ _id: Id<"tools">; name: string } | null>(null);
  const tools = useQuery(api.tools.list, { tenantId, category: category === "all" ? undefined : category });

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-2">
        <Label htmlFor="category-filter">Category</Label>
        <NativeSelect
          id="category-filter"
          className="w-48"
          value={category}
          onChange={(e) => setCategory(e.target.value as Category | "all")}
        >
          <option value="all">All categories</option>
          {CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {CATEGORY_LABEL[c]}
            </option>
          ))}
        </NativeSelect>
      </div>
      {tools === undefined ? (
        <LoadingList label="Loading tools" />
      ) : tools.length === 0 ? (
        <EmptyState
          title="No tools here yet"
          description={
            category === "all" ? "Be the first to list a tool in this neighbourhood." : "No tools in this category."
          }
        />
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {tools.map((tool) => (
            <li key={tool._id}>
              <ToolCardView
                tool={tool}
                actions={
                  tool.isMine ? null : (
                    <Button
                      size="sm"
                      aria-label={`Request ${tool.name}`}
                      onClick={() => setRequesting({ _id: tool._id, name: tool.name })}
                    >
                      Request
                    </Button>
                  )
                }
              />
            </li>
          ))}
        </ul>
      )}
      <RequestDialog tool={requesting} onClose={() => setRequesting(null)} />
    </div>
  );
}
