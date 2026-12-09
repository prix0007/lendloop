import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

/** Accessible native <select> styled like the Input primitive (keeps admin forms simple and testable). */
export function NativeSelect({ className, ...props }: ComponentProps<"select">) {
  return (
    <select
      className={cn(
        "h-9 rounded-sm border border-input bg-background px-2.5 text-sm outline-none focus-visible:border-foreground focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50 dark:bg-input/30",
        className,
      )}
      {...props}
    />
  );
}
