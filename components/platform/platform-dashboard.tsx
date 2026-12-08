"use client";
/** Platform dashboard (task 12.4): totals + per-neighbourhood table sortable by overdue / failures. Counts only. */
import { useQuery } from "convex/react";
import Link from "next/link";
import { useState } from "react";
import { api } from "@/convex/_generated/api";
import type { PlatformDashboard as PlatformDashboardData } from "@/convex/lib/views";
import { LoadingList } from "@/components/app/states";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Figure, FigureGrid } from "@/components/dashboard/tenant-dashboard";
import { formatRelativeTime } from "@/components/loans/relative-time";
import { useNow } from "@/components/loans/use-now";

type SortKey = "name" | "overdue" | "failures";

export function sortPerTenant(rows: PlatformDashboardData["perTenant"], key: SortKey) {
  const copy = [...rows];
  if (key === "overdue") copy.sort((a, b) => b.overdue - a.overdue || a.name.localeCompare(b.name));
  else if (key === "failures")
    copy.sort(
      (a, b) =>
        b.failedDeliveries + b.workflowErrorsLast7d - (a.failedDeliveries + a.workflowErrorsLast7d) ||
        a.name.localeCompare(b.name),
    );
  else copy.sort((a, b) => a.name.localeCompare(b.name));
  return copy;
}

export function PlatformDashboardView({ data, now }: { data: PlatformDashboardData; now: number }) {
  const [sort, setSort] = useState<SortKey>("name");
  const t = data.totals;
  return (
    <div className="flex flex-col gap-6">
      <FigureGrid title="Platform">
        <Figure label="Neighbourhoods" value={data.tenantsSaturated ? `${data.tenants}+` : data.tenants} />
        <Figure label="Users" value={data.usersSaturated ? `${data.users}+` : data.users} />
        <Figure label="Active members" value={t.activeMembers} />
        <Figure label="Active listings" value={t.activeListings} />
      </FigureGrid>
      <FigureGrid title="Lending (all neighbourhoods)">
        <Figure label="Pending requests" value={t.loans.pending} />
        <Figure label="Approved" value={t.loans.approved} />
        <Figure label="On loan" value={t.onLoan} />
        <Figure label="Overdue" value={t.overdue} tone={t.overdue > 0 ? "alert" : undefined} />
        <Figure label="Requests, last 7 days" value={t.requestsLast7d} />
        <Figure label="Reminders, last 7 days" value={t.remindersLast7d} />
        <Figure label="Failed deliveries" value={t.failedDeliveries} tone={t.failedDeliveries > 0 ? "alert" : undefined} />
        <Figure
          label="Last reminder run"
          value={t.lastReminderRunAt === null ? "Never" : formatRelativeTime(t.lastReminderRunAt, now)}
        />
      </FigureGrid>
      <section aria-label="Per neighbourhood" className="flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-medium text-muted-foreground">Per neighbourhood</h2>
          <span className="flex gap-2">
            <Button size="sm" variant={sort === "overdue" ? "default" : "outline"} onClick={() => setSort("overdue")}>
              Sort by overdue
            </Button>
            <Button size="sm" variant={sort === "failures" ? "default" : "outline"} onClick={() => setSort("failures")}>
              Sort by failures
            </Button>
          </span>
        </div>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Neighbourhood</TableHead>
              <TableHead>Members</TableHead>
              <TableHead>Overdue</TableHead>
              <TableHead>Failed deliveries</TableHead>
              <TableHead>Workflow errors (7d)</TableHead>
              <TableHead>Oversight</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {sortPerTenant(data.perTenant, sort).map((row) => (
              <TableRow key={row.tenantId} data-testid="tenant-row">
                <TableCell className="font-medium">{row.name}</TableCell>
                <TableCell>{row.activeMembers}</TableCell>
                <TableCell>{row.overdue}</TableCell>
                <TableCell>{row.failedDeliveries}</TableCell>
                <TableCell>{row.workflowErrorsLast7d}</TableCell>
                <TableCell>
                  <Link className="underline underline-offset-4" href={`/n/${row.slug}/dashboard`}>
                    {`Open ${row.name}`}
                  </Link>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </section>
    </div>
  );
}

export function PlatformDashboard() {
  const data = useQuery(api.dashboard.platform, {});
  const now = useNow();
  if (data === undefined) return <LoadingList rows={4} label="Loading platform dashboard" />;
  return <PlatformDashboardView data={data} now={now} />;
}
