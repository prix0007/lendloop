"use client";
import { useQuery } from "convex/react";
import { useState } from "react";
import { EmptyState, LoadingList } from "@/components/app/states";
import { useTenant } from "@/components/app/tenant-context";
import { useAppMutation } from "@/components/app/use-app-mutation";
import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { Button } from "@/components/ui/button";
import { api } from "@/convex/_generated/api";
import type { ToolCard } from "@/convex/lib/views";
import { ToolCardView } from "./tool-card";
import { ToolFormDialog, type ToolFormTarget } from "./tool-form-dialog";

export function MyListings() {
  const { tenantId } = useTenant();
  const tools = useQuery(api.tools.listMine, { tenantId });
  const [form, setForm] = useState<ToolFormTarget | null>(null);
  const [deleting, setDeleting] = useState<ToolCard | null>(null);
  const remove = useAppMutation(api.tools.remove, { success: "Listing deleted" });

  return (
    <div className="flex flex-col gap-4">
      <div>
        <Button onClick={() => setForm({ mode: "create" })}>List a tool</Button>
      </div>
      {tools === undefined ? (
        <LoadingList label="Loading your listings" />
      ) : tools.length === 0 ? (
        <EmptyState
          title="You haven't listed any tools yet"
          description="List your first tool so neighbours can borrow it."
          action={<Button onClick={() => setForm({ mode: "create" })}>List your first tool</Button>}
        />
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {tools.map((tool) => (
            <li key={tool._id}>
              <ToolCardView
                tool={tool}
                actions={
                  <>
                    <Button
                      size="sm"
                      variant="outline"
                      aria-label={`Edit ${tool.name}`}
                      onClick={() =>
                        setForm({
                          mode: "edit",
                          toolId: tool._id,
                          name: tool.name,
                          category: tool.category,
                          condition: tool.condition,
                          description: tool.description,
                        })
                      }
                    >
                      Edit
                    </Button>
                    <Button
                      size="sm"
                      variant="destructive"
                      aria-label={`Delete ${tool.name}`}
                      onClick={() => setDeleting(tool)}
                    >
                      Delete
                    </Button>
                  </>
                }
              />
            </li>
          ))}
        </ul>
      )}
      <ToolFormDialog target={form} onClose={() => setForm(null)} />
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => (open ? undefined : setDeleting(null))}
        title={deleting ? `Delete ${deleting.name}?` : "Delete listing?"}
        description="Pending requests will be declined. Loan history is kept. This can't be undone."
        confirmLabel="Delete"
        destructive
        onConfirm={async () => {
          if (deleting) await remove.run({ tenantId, toolId: deleting._id });
        }}
      />
    </div>
  );
}
