"use client";
/** /join: explains how to join with an invite, accepts a pasted invite link, lists the user's memberships. */
import { useConvexAuth, useQuery } from "convex/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { ArrowRight, Clock, Home, Link2, MailOpen, UserCheck } from "lucide-react";
import { api } from "@/convex/_generated/api";
import { LoadingList } from "@/components/app/states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { StartNeighbourhood } from "./start-neighbourhood";

const TOKEN_RE = /^[A-Za-z0-9_-]{1,256}$/;

/** Accepts a full invite URL (…/join/<token>) or the bare token. Returns null if it can't be one. */
export function parseInviteToken(raw: string): string | null {
  const value = raw.trim();
  if (!value) return null;
  const match = value.match(/\/join\/([^/?#\s]+)/);
  const token = match ? match[1] : value;
  return TOKEN_RE.test(token) ? token : null;
}

const STEPS = [
  { icon: MailOpen, title: "Get an invite", body: "A neighbourhood admin sends you an invite link." },
  { icon: Link2, title: "Open it here", body: "Click the link, or paste it in the box above." },
  { icon: UserCheck, title: "Start borrowing", body: "Some neighbourhoods approve new members first." },
] as const;

function InviteForm() {
  const router = useRouter();
  const inputId = useId();
  const errorId = useId();
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const token = parseInviteToken(value);
    if (!token) return setError("That doesn't look like an invite link. Copy the whole link and try again.");
    setError(null);
    router.push(`/join/${encodeURIComponent(token)}`);
  }

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-2">
      <label htmlFor={inputId} className="text-sm font-medium">
        Have an invite link?
      </label>
      <div className="flex flex-col gap-2 sm:flex-row">
        <Input
          id={inputId}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="Paste your invite link"
          autoComplete="off"
          spellCheck={false}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
        />
        <Button type="submit" size="lg" className="h-10 shrink-0">
          Join
        </Button>
      </div>
      {error ? (
        <p id={errorId} role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </form>
  );
}

export function JoinPageContent() {
  const { isAuthenticated, isLoading } = useConvexAuth();
  const memberships = useQuery(api.tenants.myMemberships, isAuthenticated ? {} : "skip");

  if (isLoading || (isAuthenticated && memberships === undefined)) {
    return <LoadingList rows={2} label="Loading" />;
  }
  const active = (memberships ?? []).filter((m) => m.status === "active");
  const pending = (memberships ?? []).filter((m) => m.status === "pending");
  const hasAny = active.length + pending.length > 0;

  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-col items-center gap-3 text-center">
        <span aria-hidden className="grid size-14 place-items-center rounded-2xl bg-primary-soft text-primary">
          <Home className="size-7" />
        </span>
        <h1 className="text-3xl font-semibold tracking-tight">
          {hasAny ? "Your neighbourhoods" : "Join a neighbourhood"}
        </h1>
        <p className="max-w-md text-muted-foreground">
          LendLoop works inside invite-only neighbourhoods. To join one, open the invite link a neighbourhood admin
          shared with you. Ask an admin if you don&apos;t have one.
        </p>
      </header>

      {active.length > 0 ? (
        <section aria-labelledby="your-n" className="flex flex-col gap-3">
          <h2 id="your-n" className="text-sm font-semibold text-muted-foreground">
            Your neighbourhoods
          </h2>
          <ul className="flex flex-col gap-2">
            {active.map((m) => (
              <li key={m.tenantId}>
                <Link
                  href={`/n/${m.slug}/tools`}
                  className="group flex items-center gap-3 rounded-lg border bg-background p-4 transition-shadow hover:shadow-card focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
                >
                  <span aria-hidden className="grid size-10 place-items-center rounded-md bg-primary-soft text-primary">
                    <Home className="size-5" />
                  </span>
                  <span className="flex-1 font-semibold">{m.name}</span>
                  {m.role === "admin" ? <Badge variant="secondary">Admin</Badge> : null}
                  <ArrowRight
                    aria-hidden
                    className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5"
                  />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {pending.length > 0 ? (
        <section aria-labelledby="pending-n" className="flex flex-col gap-3">
          <h2 id="pending-n" className="text-sm font-semibold text-muted-foreground">
            Waiting for approval
          </h2>
          <ul className="flex flex-col gap-2">
            {pending.map((m) => (
              <li key={m.tenantId} className="flex items-center gap-3 rounded-lg border bg-background p-4">
                <span aria-hidden className="grid size-10 place-items-center rounded-md bg-muted text-muted-foreground">
                  <Clock className="size-5" />
                </span>
                <span className="flex-1 font-semibold">{m.name}</span>
                <Badge variant="outline">Pending</Badge>
              </li>
            ))}
          </ul>
          <p className="text-sm text-muted-foreground">An admin will review your request. Check back here soon.</p>
        </section>
      ) : null}

      <section aria-label="Join with an invite" className="rounded-lg border bg-background p-5 shadow-card">
        <InviteForm />
      </section>

      {isAuthenticated ? <StartNeighbourhood /> : null}

      <section aria-labelledby="how-join" className="flex flex-col gap-3">
        <h2 id="how-join" className="text-sm font-semibold text-muted-foreground">
          How joining works
        </h2>
        <ol className="grid gap-3 sm:grid-cols-3">
          {STEPS.map((s, i) => (
            <li key={s.title} className="flex flex-col gap-2 rounded-lg border bg-background p-4">
              <span className="flex items-center gap-2 text-xs font-semibold text-primary">
                <s.icon aria-hidden className="size-4" />
                Step {i + 1}
              </span>
              <span className="font-semibold">{s.title}</span>
              <span className="text-sm text-muted-foreground">{s.body}</span>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
