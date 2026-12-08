"use client";
/** Message composer with length counter, rate-limit and read-only/blocked states (task 13.2). */
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { LIMITS } from "@/convex/lib/validators";

const WINDOW_MS = 60_000;
const MAX_PER_WINDOW = 30;

export function Composer({
  disabledReason,
  onSend,
  pending,
}: {
  disabledReason: string | null;
  /** Resolves true when the message was accepted. */
  onSend: (body: string) => Promise<boolean>;
  pending: boolean;
}) {
  const [text, setText] = useState("");
  const [now, setNow] = useState(() => Date.now());
  const [sent, setSent] = useState<number[]>([]);

  useEffect(() => {
    const live = sent.filter((t) => now - t < WINDOW_MS);
    if (live.length < MAX_PER_WINDOW) return;
    const wait = Math.max(0, live[0] + WINDOW_MS - Date.now()) + 1;
    const id = setTimeout(() => setNow(Date.now()), wait);
    return () => clearTimeout(id);
  }, [sent, now]);

  if (disabledReason) {
    return (
      <p role="status" className="rounded-lg border border-dashed p-3 text-sm text-muted-foreground">
        {disabledReason}
      </p>
    );
  }

  const trimmed = text.trim();
  const recent = sent.filter((t) => now - t < WINDOW_MS);
  const limited = recent.length >= MAX_PER_WINDOW;
  const tooLong = text.length > LIMITS.message.max;
  const canSend = !pending && !limited && !tooLong && trimmed.length >= LIMITS.message.min;

  async function submit() {
    if (!canSend) return;
    const t0 = Date.now();
    if (sent.filter((t) => t0 - t < WINDOW_MS).length >= MAX_PER_WINDOW) return;
    const ok = await onSend(trimmed);
    if (ok) {
      const at = Date.now();
      setSent((prev) => [...prev.filter((t) => at - t < WINDOW_MS), at]);
      setText("");
      setNow(at);
    }
  }

  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <label htmlFor="chat-composer" className="sr-only">
        Message
      </label>
      <Textarea
        id="chat-composer"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            void submit();
          }
        }}
        aria-invalid={tooLong}
        placeholder="Write a message"
      />
      <div className="flex items-center justify-between gap-2">
        <span className={tooLong ? "text-sm text-destructive" : "text-sm text-muted-foreground"} aria-live="polite">
          {text.length}/{LIMITS.message.max}
        </span>
        {limited ? (
          <span role="alert" className="text-sm text-destructive">
            You&apos;re sending messages too quickly. Please wait a moment.
          </span>
        ) : null}
        <Button type="submit" disabled={!canSend}>
          Send
        </Button>
      </div>
    </form>
  );
}
