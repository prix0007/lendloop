"use client";
import { useState, type FormEvent } from "react";
import { CATEGORY_LABEL, CONDITION_LABEL } from "@/components/app/badges";
import { useTenant } from "@/components/app/tenant-context";
import { useAppMutation } from "@/components/app/use-app-mutation";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { LIMITS, type Category, type Condition } from "@/convex/lib/validators";
import { NativeSelect } from "./native-select";

export type ToolFormTarget =
  | { mode: "create" }
  | {
      mode: "edit";
      toolId: Id<"tools">;
      name: string;
      category: Category;
      condition: Condition;
      description: string;
    };

export function validateToolFields(name: string, description: string): string | null {
  const n = name.trim().length;
  const d = description.trim().length;
  if (n < LIMITS.toolName.min || n > LIMITS.toolName.max)
    return `Name must be ${LIMITS.toolName.min}–${LIMITS.toolName.max} characters`;
  if (d < LIMITS.toolDescription.min || d > LIMITS.toolDescription.max)
    return `Description must be ${LIMITS.toolDescription.min}–${LIMITS.toolDescription.max} characters`;
  return null;
}

/** Create / edit listing dialog. The owner is never sent: the server derives it from the session. */
export function ToolFormDialog({ target, onClose }: { target: ToolFormTarget | null; onClose: () => void }) {
  return (
    <Dialog open={target !== null} onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent>
        {target ? <ToolForm key={target.mode === "edit" ? target.toolId : "new"} target={target} onClose={onClose} /> : null}
      </DialogContent>
    </Dialog>
  );
}

function ToolForm({ target, onClose }: { target: ToolFormTarget; onClose: () => void }) {
  const { tenantId } = useTenant();
  const editing = target.mode === "edit" ? target : null;
  const [name, setName] = useState(editing?.name ?? "");
  const [category, setCategory] = useState<Category>(editing?.category ?? "other");
  const [condition, setCondition] = useState<Condition>(editing?.condition ?? "good");
  const [description, setDescription] = useState(editing?.description ?? "");
  const [error, setError] = useState<string | null>(null);
  const create = useAppMutation(api.tools.create, { success: "Listing created" });
  const update = useAppMutation(api.tools.update, { success: "Listing updated" });
  const pending = create.pending || update.pending;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const problem = validateToolFields(name, description);
    setError(problem);
    if (problem) return;
    const fields = { tenantId, name: name.trim(), category, condition, description: description.trim() };
    const result = editing ? await update.run({ ...fields, toolId: editing.toolId }) : await create.run(fields);
    if (result !== undefined) onClose();
  }

  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-4">
      <DialogHeader>
        <DialogTitle>{editing ? "Edit listing" : "List a tool"}</DialogTitle>
        <DialogDescription>Neighbours in this neighbourhood will be able to request it.</DialogDescription>
      </DialogHeader>
      <div className="grid gap-1.5">
        <Label htmlFor="tool-name">Name</Label>
        <Input
          id="tool-name"
          value={name}
          maxLength={LIMITS.toolName.max}
          aria-invalid={error !== null}
          onChange={(e) => setName(e.target.value)}
        />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="tool-category">Category</Label>
        <NativeSelect id="tool-category" value={category} onChange={(e) => setCategory(e.target.value as Category)}>
          {(Object.keys(CATEGORY_LABEL) as Category[]).map((c) => (
            <option key={c} value={c}>
              {CATEGORY_LABEL[c]}
            </option>
          ))}
        </NativeSelect>
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="tool-condition">Condition</Label>
        <NativeSelect
          id="tool-condition"
          value={condition}
          onChange={(e) => setCondition(e.target.value as Condition)}
        >
          {(Object.keys(CONDITION_LABEL) as Condition[]).map((c) => (
            <option key={c} value={c}>
              {CONDITION_LABEL[c]}
            </option>
          ))}
        </NativeSelect>
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="tool-description">Description</Label>
        <Textarea
          id="tool-description"
          value={description}
          maxLength={LIMITS.toolDescription.max}
          aria-invalid={error !== null}
          onChange={(e) => setDescription(e.target.value)}
        />
        <p className="text-xs text-muted-foreground">
          {description.length}/{LIMITS.toolDescription.max}
        </p>
      </div>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : editing ? "Save changes" : "Create listing"}
        </Button>
      </DialogFooter>
    </form>
  );
}
