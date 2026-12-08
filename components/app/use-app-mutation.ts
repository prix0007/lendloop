"use client";
/**
 * FROZEN CONTRACT (Wave 0). The ONE way UI code runs a Convex mutation: wraps useMutation, shows a
 * success toast and maps our AppError codes to user-facing error toasts (spec tool-listings
 * "Action feedback"). Returns { run, pending }. `run` resolves to the result or undefined on error.
 */
import { useMutation } from "convex/react";
import type { FunctionArgs, FunctionReference, FunctionReturnType } from "convex/server";
import { useCallback, useState } from "react";
import { toast } from "sonner";
import { readAppError } from "@/convex/lib/errors";

export function useAppMutation<M extends FunctionReference<"mutation">>(
  fn: M,
  opts?: { success?: string | ((r: FunctionReturnType<M>) => string) },
) {
  const mutate = useMutation(fn);
  const [pending, setPending] = useState(false);
  const run = useCallback(
    async (args: FunctionArgs<M>): Promise<FunctionReturnType<M> | undefined> => {
      setPending(true);
      try {
        const result = await mutate(args);
        if (opts?.success) toast.success(typeof opts.success === "function" ? opts.success(result) : opts.success);
        return result;
      } catch (err) {
        const app = readAppError(err);
        toast.error(app ? app.message : "Something went wrong. Please try again.");
        return undefined;
      } finally {
        setPending(false);
      }
    },
    [mutate, opts],
  );
  return { run, pending };
}
