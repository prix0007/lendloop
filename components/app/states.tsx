/**
 * FROZEN SHARED PRIMITIVES (Wave 0). Every list view MUST use these for its loading / empty /
 * error states (spec tool-listings "Usable, accessible list states").
 */
import type { ReactNode } from "react";
import { Skeleton } from "@/components/ui/skeleton";

export function LoadingList({ rows = 3, label = "Loading" }: { rows?: number; label?: string }) {
  return (
    <div role="status" aria-live="polite" aria-label={label} className="flex flex-col gap-3">
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} className="h-16 w-full" />
      ))}
      <span className="sr-only">{label}…</span>
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed p-10 text-center">
      <p className="font-medium">{title}</p>
      {description ? <p className="text-sm text-muted-foreground">{description}</p> : null}
      {action ? <div className="mt-2">{action}</div> : null}
    </div>
  );
}

export function ErrorState({ message, retry }: { message: string; retry?: () => void }) {
  return (
    <div role="alert" className="flex flex-col items-center gap-2 rounded-lg border border-destructive/40 p-6 text-center">
      <p className="text-sm text-destructive">{message}</p>
      {retry ? (
        <button type="button" onClick={retry} className="text-sm underline underline-offset-4">
          Try again
        </button>
      ) : null}
    </div>
  );
}
