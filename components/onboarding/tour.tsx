"use client";
/**
 * First-run onboarding tour (spec onboarding-tour; DESIGN.md "Onboarding tour").
 *
 * - Starts automatically the first time a member opens a neighbourhood (`me.tourCompleted === false`),
 *   never for a platform admin in oversight.
 * - Finishing, skipping or pressing Esc records completion once via `users.completeTour`.
 * - `useTour().start()` replays it (the help button) without touching the stored completion.
 * - Each step highlights a `[data-tour="<target>"]` element with a cut-out scrim; steps whose
 *   target is missing (e.g. no admin group) are dropped, so the count is always accurate.
 */
import { useMutation, useQuery } from "convex/react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { api } from "@/convex/_generated/api";
import { Button } from "@/components/ui/button";

export type TourStep = { id: string; target?: string; title: string; body: string };

export function buildTourSteps({
  tenantName,
  firstName,
  isAdmin,
}: {
  tenantName: string;
  firstName?: string;
  isAdmin: boolean;
}): TourStep[] {
  const steps: TourStep[] = [
    {
      id: "welcome",
      title: firstName ? `Welcome to ${tenantName}, ${firstName}!` : `Welcome to ${tenantName}!`,
      body: "LendLoop helps neighbours borrow and lend the things they own. Here’s a 30-second look around.",
    },
    {
      id: "tools",
      target: "nav-tools",
      title: "Browse tools",
      body: "Everything your neighbours lend lives here. Filter by category, then press Request to borrow it for specific dates.",
    },
    {
      id: "listings",
      target: "nav-my-listings",
      title: "Lend your own tools",
      body: "List a drill, a ladder or a tent in a minute. You decide who borrows it and when.",
    },
    {
      id: "requests",
      target: "nav-my-requests",
      title: "Track requests",
      body: "Follow what you’ve asked to borrow here. Requests for your tools arrive under Incoming, where you approve or decline them.",
    },
    {
      id: "chat",
      target: "nav-chat",
      title: "Chat with neighbours",
      body: "Every loan gets its own thread, plus a neighbourhood channel and direct messages. The badge counts unread messages.",
    },
    {
      id: "switcher",
      target: "switcher",
      title: "Switch neighbourhoods",
      body: "Belong to more than one neighbourhood? Switch here, or join another with an invite link.",
    },
  ];
  if (isAdmin) {
    steps.push({
      id: "admin",
      target: "nav-admin",
      title: "Run your neighbourhood",
      body: "As an admin you’ll find the dashboard, members and invites, moderation and the audit log here.",
    });
  }
  steps.push({
    id: "help",
    target: "help",
    title: "Need a refresher?",
    body: "Replay this tour from here at any time. Happy lending!",
  });
  return steps;
}

type TourApi = { start: () => void };
const TourCtx = createContext<TourApi | null>(null);

/** Replay control for the help button. No-op outside a TourProvider. */
export function useTour(): TourApi {
  return useContext(TourCtx) ?? { start: () => {} };
}

export function TourProvider({
  tenantName,
  isAdmin,
  oversight,
  children,
}: {
  tenantName: string;
  isAdmin: boolean;
  oversight: boolean;
  children: ReactNode;
}) {
  // Oversight never shows the tour, and must not run queries before the grant is recorded (CC7.2).
  const me = useQuery(api.users.me, oversight ? "skip" : {});
  const completeTour = useMutation(api.users.completeTour);
  const [open, setOpen] = useState(false);
  const autoStarted = useRef(false);

  useEffect(() => {
    if (autoStarted.current || oversight || !me || me.tourCompleted) return;
    autoStarted.current = true;
    setOpen(true);
  }, [me, oversight]);

  const finish = useCallback(() => {
    setOpen(false);
    if (me && !me.tourCompleted) void completeTour({}).catch(() => {});
  }, [me, completeTour]);

  const steps = useMemo(
    () => buildTourSteps({ tenantName, firstName: me?.firstName, isAdmin }),
    [tenantName, me?.firstName, isAdmin],
  );
  const control = useMemo<TourApi>(() => ({ start: () => setOpen(true) }), []);

  return (
    <TourCtx.Provider value={control}>
      {children}
      {open ? <TourOverlay steps={steps} onClose={finish} /> : null}
    </TourCtx.Provider>
  );
}

const PAD = 6;
const CARD_W = 340;
const GAP = 12;

type Rect = { top: number; left: number; width: number; height: number };

function findTarget(target?: string): HTMLElement | null {
  if (!target || typeof document === "undefined") return null;
  return document.querySelector<HTMLElement>(`[data-tour="${target}"]`);
}

export function TourOverlay({ steps: allSteps, onClose }: { steps: TourStep[]; onClose: () => void }) {
  // Drop steps whose anchor is not on the page (welcome has no target and always stays). The tour
  // mounts after the shell, so the anchors are already in the DOM when this runs.
  const steps = allSteps.filter((s) => !s.target || findTarget(s.target));
  const [index, setIndex] = useState(0);
  const [rect, setRect] = useState<Rect | null>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const bodyId = useId();
  const step = steps[Math.min(index, steps.length - 1)];
  const last = index >= steps.length - 1;

  const target = step?.target;
  useLayoutEffect(() => {
    const measure = () => {
      const el = findTarget(target);
      if (!el) return setRect(null);
      const r = el.getBoundingClientRect();
      setRect({ top: r.top - PAD, left: r.left - PAD, width: r.width + PAD * 2, height: r.height + PAD * 2 });
    };
    findTarget(target)?.scrollIntoView?.({ block: "nearest", inline: "center" });
    const frame = requestAnimationFrame(measure);
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
    };
  }, [target]);

  // Move focus into the step card on every step (screen readers announce title + "Step n of m").
  useEffect(() => {
    cardRef.current?.focus();
  }, [index]);

  const next = () => (last ? onClose() : setIndex((i) => i + 1));
  const back = () => setIndex((i) => Math.max(0, i - 1));

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape") {
      e.preventDefault();
      onClose();
      return;
    }
    if (e.key === "ArrowRight") next();
    if (e.key === "ArrowLeft") back();
    if (e.key !== "Tab" || !cardRef.current) return;
    // Keep keyboard focus inside the tour card while it is open.
    const focusables = cardRef.current.querySelectorAll<HTMLElement>("button:not([disabled])");
    if (focusables.length === 0) return;
    const first = focusables[0];
    const lastEl = focusables[focusables.length - 1];
    if (e.shiftKey && (document.activeElement === first || document.activeElement === cardRef.current)) {
      e.preventDefault();
      lastEl.focus();
    } else if (!e.shiftKey && document.activeElement === lastEl) {
      e.preventDefault();
      first.focus();
    }
  };

  if (!step) return null;

  const vw = typeof window === "undefined" ? 1024 : window.innerWidth;
  const vh = typeof window === "undefined" ? 768 : window.innerHeight;
  const width = Math.min(CARD_W, vw - 32);
  let cardStyle: CSSProperties;
  if (rect) {
    const below = rect.top + rect.height + GAP;
    const placeBelow = below + 220 < vh || rect.top < 240;
    const left = Math.min(Math.max(16, rect.left + rect.width / 2 - width / 2), vw - width - 16);
    cardStyle = placeBelow ? { top: below, left, width } : { bottom: vh - rect.top + GAP, left, width };
  } else {
    cardStyle = { top: "50%", left: "50%", width, transform: "translate(-50%, -50%)" };
  }

  return (
    <div className="fixed inset-0 z-[100]" data-testid="onboarding-tour">
      {/* Click-catcher: the page stays visible but is not interactive while the tour is open. */}
      <div aria-hidden className={rect ? "absolute inset-0" : "absolute inset-0 bg-black/50"} />
      {rect ? (
        <div
          aria-hidden
          className="pointer-events-none absolute rounded-lg ring-2 ring-primary transition-all duration-150"
          style={{ ...rect, boxShadow: "0 0 0 9999px rgb(0 0 0 / 0.5)" }}
        />
      ) : null}
      <div
        ref={cardRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={bodyId}
        tabIndex={-1}
        onKeyDown={onKeyDown}
        className="absolute flex flex-col gap-3 rounded-lg bg-card p-5 text-card-foreground shadow-card outline-none"
        style={cardStyle}
      >
        <p className="text-xs font-semibold tracking-wide text-primary uppercase">
          Step {index + 1} of {steps.length}
        </p>
        <h2 id={titleId} className="text-lg leading-snug font-semibold">
          {step.title}
        </h2>
        <p id={bodyId} className="text-sm leading-relaxed text-muted-foreground">
          {step.body}
        </p>
        <div className="flex items-center gap-1.5" aria-hidden>
          {steps.map((s, i) => (
            <span
              key={s.id}
              className={i === index ? "h-1.5 w-5 rounded-full bg-primary" : "h-1.5 w-1.5 rounded-full bg-border"}
            />
          ))}
        </div>
        <div className="mt-1 flex items-center justify-between gap-2">
          {last ? (
            <span />
          ) : (
            <Button variant="ghost" size="sm" onClick={onClose}>
              Skip tour
            </Button>
          )}
          <div className="flex gap-2">
            {index > 0 ? (
              <Button variant="outline" size="sm" onClick={back}>
                Back
              </Button>
            ) : null}
            <Button size="sm" onClick={next}>
              {last ? "Done" : index === 0 ? "Show me around" : "Next"}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
