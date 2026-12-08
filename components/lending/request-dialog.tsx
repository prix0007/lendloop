"use client";
import { useState, type FormEvent } from "react";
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
import { useAppMutation } from "@/components/app/use-app-mutation";
import { useTenant } from "@/components/app/tenant-context";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { addDays, todayUtc, validateLoanRange } from "@/convex/lib/dates";
import { LIMITS } from "@/convex/lib/validators";

type RequestTarget = { _id: Id<"tools">; name: string };

/** Borrow-request dialog. Client validation mirrors validateLoanRange; the server is authoritative. */
export function RequestDialog({ tool, onClose }: { tool: RequestTarget | null; onClose: () => void }) {
  return (
    <Dialog open={tool !== null} onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent>{tool ? <RequestForm key={tool._id} tool={tool} onClose={onClose} /> : null}</DialogContent>
    </Dialog>
  );
}

function RequestForm({ tool, onClose }: { tool: RequestTarget; onClose: () => void }) {
  const { tenantId } = useTenant();
  const today = todayUtc();
  const [startDate, setStartDate] = useState(today);
  const [endDate, setEndDate] = useState(today);
  const [error, setError] = useState<{ field: "startDate" | "endDate"; message: string } | null>(null);
  const { run, pending } = useAppMutation(api.loans.request, { success: "Request sent" });

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const problem = validateLoanRange(startDate, endDate, todayUtc());
    setError(problem);
    if (problem) return;
    const id = await run({ tenantId, toolId: tool._id, startDate, endDate });
    if (id !== undefined) onClose();
  }

  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-4">
      <DialogHeader>
        <DialogTitle>Request {tool.name}</DialogTitle>
        <DialogDescription>
          Pick the dates you need it. Loans last at most {LIMITS.loanMaxDays} days and must start within{" "}
          {LIMITS.loanMaxLeadDays} days.
        </DialogDescription>
      </DialogHeader>
      <div className="grid gap-1.5">
        <Label htmlFor="loan-start">Start date</Label>
        <Input
          id="loan-start"
          type="date"
          value={startDate}
          min={today}
          max={addDays(today, LIMITS.loanMaxLeadDays)}
          aria-invalid={error?.field === "startDate"}
          aria-describedby={error ? "loan-range-error" : undefined}
          onChange={(e) => setStartDate(e.target.value)}
        />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="loan-end">End date</Label>
        <Input
          id="loan-end"
          type="date"
          value={endDate}
          min={startDate || today}
          aria-invalid={error?.field === "endDate"}
          aria-describedby={error ? "loan-range-error" : undefined}
          onChange={(e) => setEndDate(e.target.value)}
        />
      </div>
      {error ? (
        <p id="loan-range-error" role="alert" className="text-sm text-destructive">
          {error.message}
        </p>
      ) : null}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" disabled={pending}>
          {pending ? "Sending…" : "Send request"}
        </Button>
      </DialogFooter>
    </form>
  );
}
