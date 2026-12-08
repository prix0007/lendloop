"use client";
import { ErrorState } from "@/components/app/states";

export default function AppError({ reset }: { error: Error; reset: () => void }) {
  return <ErrorState message="Something went wrong loading this page." retry={reset} />;
}
