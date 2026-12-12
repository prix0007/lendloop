"use client";
/**
 * /join: request a new neighbourhood (spec neighbourhood-requests). Shows the caller's latest request
 * status (waiting / approved / not approved) and, when nothing is pending, a short form.
 */
import { useQuery } from "convex/react";
import Link from "next/link";
import { useId, useState } from "react";
import { ArrowRight, CheckCircle2, Clock, Plus, XCircle } from "lucide-react";
import { api } from "@/convex/_generated/api";
import type { MyTenantRequest } from "@/convex/lib/views";
import { LIMITS } from "@/convex/lib/validators";
import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { useAppMutation } from "@/components/app/use-app-mutation";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

/** "Elm Row, North!" -> "elm-row-north" within the slug rules. */
export function slugify(name: string): string {
  return name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, LIMITS.tenantSlug.max)
    .replace(/-+$/, "");
}

function PendingCard({ request }: { request: MyTenantRequest }) {
  const [confirm, setConfirm] = useState(false);
  const withdraw = useAppMutation(api.tenantRequests.withdraw, { success: "Request withdrawn" });
  return (
    <div role="status" className="flex flex-col gap-3 sm:flex-row sm:items-center">
      <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-md bg-muted text-muted-foreground">
        <Clock className="size-5" />
      </span>
      <div className="flex flex-1 flex-col">
        <span className="font-semibold">{request.name} is waiting for review</span>
        <span className="text-sm text-muted-foreground">
          A LendLoop admin will look at it soon. You&apos;ll be its admin once it&apos;s approved.
        </span>
      </div>
      <Button variant="outline" size="sm" disabled={withdraw.pending} onClick={() => setConfirm(true)}>
        Withdraw request
      </Button>
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title={`Withdraw your request for ${request.name}?`}
        confirmLabel="Withdraw"
        destructive
        onConfirm={async () => {
          await withdraw.run({ requestId: request._id });
        }}
      />
    </div>
  );
}

function DecisionNotice({ request }: { request: MyTenantRequest }) {
  if (request.status === "approved" && request.tenantSlug) {
    return (
      <div role="status" className="flex flex-col gap-3 rounded-md bg-primary-soft p-3 sm:flex-row sm:items-center">
        <CheckCircle2 aria-hidden className="size-5 shrink-0 text-primary" />
        <span className="flex-1 text-sm">
          <span className="font-semibold">{request.name}</span> was approved. You&apos;re its admin: invite your
          neighbours from its Members page.
        </span>
        <Link href={`/n/${request.tenantSlug}/tools`} className={cn(buttonVariants({ size: "sm" }))}>
          Open {request.name}
          <ArrowRight aria-hidden />
        </Link>
      </div>
    );
  }
  if (request.status === "rejected") {
    return (
      <div role="status" className="flex gap-3 rounded-md bg-muted p-3 text-sm">
        <XCircle aria-hidden className="mt-0.5 size-5 shrink-0 text-muted-foreground" />
        <span>
          Your request for <span className="font-semibold">{request.name}</span> wasn&apos;t approved
          {request.decisionReason ? (
            <>
              : <q>{request.decisionReason}</q>
            </>
          ) : (
            "."
          )}{" "}
          You can send a new request below.
        </span>
      </div>
    );
  }
  return null;
}

function RequestForm({ onDone }: { onDone: () => void }) {
  const ids = { name: useId(), slug: useId(), reason: useId(), slugHint: useId() };
  const submit = useAppMutation(api.tenantRequests.submit, { success: "Request sent for review" });
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugEdited, setSlugEdited] = useState(false);
  const [reason, setReason] = useState("");
  const effectiveSlug = slugEdited ? slug : slugify(name);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const id = await submit.run({ name: name.trim(), slug: effectiveSlug, reason: reason.trim() || undefined });
    if (id) onDone();
  }

  return (
    <form onSubmit={onSubmit} aria-label="Request a neighbourhood" className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <label htmlFor={ids.name} className="text-sm font-medium">
          Neighbourhood name
        </label>
        <Input
          id={ids.name}
          required
          value={name}
          maxLength={LIMITS.tenantName.max}
          placeholder="Elm Row"
          onChange={(e) => setName(e.target.value)}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={ids.slug} className="text-sm font-medium">
          Address
        </label>
        <div className="flex items-center rounded-sm border focus-within:border-foreground">
          <span className="pl-3 text-sm text-muted-foreground select-none">lendloop/n/</span>
          <input
            id={ids.slug}
            required
            value={effectiveSlug}
            maxLength={LIMITS.tenantSlug.max}
            aria-describedby={ids.slugHint}
            onChange={(e) => {
              setSlugEdited(true);
              setSlug(e.target.value.toLowerCase());
            }}
            className="h-10 min-w-0 flex-1 bg-transparent pr-3 text-sm outline-none"
          />
        </div>
        <p id={ids.slugHint} className="text-xs text-muted-foreground">
          {LIMITS.tenantSlug.min}-{LIMITS.tenantSlug.max} characters: lowercase letters, numbers and hyphens.
        </p>
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={ids.reason} className="text-sm font-medium">
          Why this neighbourhood? <span className="font-normal text-muted-foreground">(optional)</span>
        </label>
        <Textarea
          id={ids.reason}
          value={reason}
          maxLength={LIMITS.tenantRequestReason.max}
          rows={3}
          placeholder="e.g. the 40 houses on Elm Row and Birch Close"
          onChange={(e) => setReason(e.target.value)}
        />
      </div>
      <div className="flex gap-2">
        <Button type="submit" disabled={submit.pending}>
          Send for review
        </Button>
        <Button type="button" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

export function StartNeighbourhood() {
  const mine = useQuery(api.tenantRequests.listMine, {});
  const [open, setOpen] = useState(false);
  if (mine === undefined) return null;
  const pending = mine.find((r) => r.status === "pending");
  const latest = mine[0];

  return (
    <section aria-labelledby="start-n" className="flex flex-col gap-4 rounded-lg border bg-background p-5">
      <div className="flex flex-col gap-1">
        <h2 id="start-n" className="font-semibold">
          Start a neighbourhood
        </h2>
        {!pending ? (
          <p className="text-sm text-muted-foreground">
            No neighbourhood for your street yet? Ask for one. A LendLoop admin reviews each request.
          </p>
        ) : null}
      </div>
      {pending ? <PendingCard request={pending} /> : null}
      {!pending && latest ? <DecisionNotice request={latest} /> : null}
      {!pending ? (
        open ? (
          <RequestForm onDone={() => setOpen(false)} />
        ) : (
          <Button variant="outline" className="self-start" onClick={() => setOpen(true)}>
            <Plus aria-hidden />
            Request a neighbourhood
          </Button>
        )
      ) : null}
    </section>
  );
}
