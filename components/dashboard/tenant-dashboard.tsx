"use client";
/** Neighbourhood dashboard (task 12.1). Live via useQuery; counts and timestamps only. */
import { useQuery } from "convex/react";
import Link from "next/link";
import { api } from "@/convex/_generated/api";
import type { TenantDashboard as TenantDashboardData } from "@/convex/lib/views";
import { LoadingList } from "@/components/app/states";
import { useTenant } from "@/components/app/tenant-context";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatRelativeTime } from "@/components/loans/relative-time";
import { useNow } from "@/components/loans/use-now";

export function Figure({
  label,
  value,
  href,
  tone,
}: {
  label: string;
  value: number | string;
  href?: string;
  tone?: "alert";
}) {
  const body = (
    <Card size="sm" className={tone === "alert" ? "border-destructive/50" : undefined}>
      <CardHeader>
        <CardTitle className="text-sm font-normal text-muted-foreground">{label}</CardTitle>
      </CardHeader>
      <CardContent>
        <p className="text-2xl font-semibold tabular-nums" data-testid={`figure-${label}`}>
          {value}
        </p>
      </CardContent>
    </Card>
  );
  return href ? (
    <Link href={href} aria-label={`${label}: ${value}. Show details`} className="rounded-xl outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
      {body}
    </Link>
  ) : (
    body
  );
}

export function FigureGrid({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section aria-label={title} className="flex flex-col gap-2">
      <h2 className="text-sm font-medium text-muted-foreground">{title}</h2>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">{children}</div>
    </section>
  );
}

export function DashboardFigures({
  data,
  href,
  now,
}: {
  data: TenantDashboardData;
  href: (path: string) => string;
  now: number;
}) {
  const lastRun = data.lastReminderRunAt === null ? "Never" : formatRelativeTime(data.lastReminderRunAt, now);
  return (
    <div className="flex flex-col gap-6">
      <FigureGrid title="Community">
        <Figure label="Active members" value={data.activeMembers} />
        <Figure label="Pending members" value={data.pendingMembers} href={href("/admin/members?status=pending")} />
        <Figure label="Active listings" value={data.activeListings} />
      </FigureGrid>
      <FigureGrid title="Loans">
        <Figure label="Pending requests" value={data.loans.pending} href={href("/admin?status=pending")} />
        <Figure label="Approved" value={data.loans.approved} href={href("/admin?status=approved")} />
        <Figure label="Returned" value={data.loans.returned} href={href("/admin?status=returned")} />
        <Figure label="Declined" value={data.loans.declined} href={href("/admin?status=declined")} />
        <Figure label="Cancelled" value={data.loans.cancelled} href={href("/admin?status=cancelled")} />
        <Figure label="On loan" value={data.onLoan} href={href("/admin?status=approved")} />
        <Figure label="Overdue" value={data.overdue} href={href("/admin?overdue=1")} tone={data.overdue > 0 ? "alert" : undefined} />
        <Figure label="Requests, last 7 days" value={data.requestsLast7d} />
      </FigureGrid>
      <FigureGrid title="Automation">
        <Figure label="Reminders, last 7 days" value={data.remindersLast7d} />
        <Figure
          label="Failed deliveries"
          value={data.failedDeliveries}
          href={`${href("/admin")}#automation`}
          tone={data.failedDeliveries > 0 ? "alert" : undefined}
        />
        <Figure
          label="Workflow errors, last 7 days"
          value={data.workflowErrorsLast7d}
          href={`${href("/admin")}#automation`}
          tone={data.workflowErrorsLast7d > 0 ? "alert" : undefined}
        />
        <Figure label="Last reminder run" value={lastRun} href={href("/admin/audit")} />
      </FigureGrid>
    </div>
  );
}

export function TenantDashboard() {
  const { tenantId, href } = useTenant();
  const data = useQuery(api.dashboard.tenant, { tenantId });
  const now = useNow();
  if (data === undefined) return <LoadingList rows={4} label="Loading dashboard" />;
  return <DashboardFigures data={data} href={href} now={now} />;
}
