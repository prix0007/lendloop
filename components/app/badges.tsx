/** FROZEN SHARED PRIMITIVES (Wave 0). Status/availability/trust badges — one visual language app-wide. */
import { Badge } from "@/components/ui/badge";
import type { Availability, LoanStatus } from "@/convex/lib/validators";

const LOAN_LABEL: Record<LoanStatus, string> = {
  pending: "Pending",
  approved: "Approved",
  declined: "Declined",
  cancelled: "Cancelled",
  returned: "Returned",
};

export function LoanStatusBadge({ status, overdue = false }: { status: LoanStatus; overdue?: boolean }) {
  if (overdue) return <Badge variant="destructive">Overdue</Badge>;
  const variant = status === "approved" ? "accent" : status === "pending" ? "secondary" : "outline";
  return <Badge variant={variant}>{LOAN_LABEL[status]}</Badge>;
}

export function AvailabilityBadge({ availability, until }: { availability: Availability; until: string | null }) {
  if (availability === "available") return <Badge variant="secondary">Available</Badge>;
  if (availability === "overdue") return <Badge variant="destructive">Overdue</Badge>;
  return <Badge variant="outline">{until ? `On loan until ${until}` : "On loan"}</Badge>;
}

export function TrustedLenderBadge() {
  return (
    <Badge variant="accent" aria-label="Trusted Lender">
      <span aria-hidden>★</span> Trusted Lender
    </Badge>
  );
}

export const CATEGORY_LABEL: Record<string, string> = {
  power_tools: "Power tools",
  hand_tools: "Hand tools",
  garden: "Garden",
  kitchen: "Kitchen",
  camping: "Camping",
  cleaning: "Cleaning",
  automotive: "Automotive",
  other: "Other",
};

export const CONDITION_LABEL: Record<string, string> = { new: "New", good: "Good", fair: "Fair", worn: "Worn" };
