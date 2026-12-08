"use client";
/** Audit log view (task 12.3): paginated, newest first, scoped by the server to this neighbourhood. */
import { usePaginatedQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { EmptyState, LoadingList } from "@/components/app/states";
import { useTenant } from "@/components/app/tenant-context";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

const PAGE_SIZE = 25;

export function formatAuditMetadata(metadata: unknown): string {
  if (metadata === null || metadata === undefined) return "";
  const text = typeof metadata === "string" ? metadata : JSON.stringify(metadata);
  return text.length > 200 ? `${text.slice(0, 200)}…` : text;
}

export function AuditLog() {
  const { tenantId } = useTenant();
  const { results, status, loadMore } = usePaginatedQuery(api.admin.auditLog, { tenantId }, { initialNumItems: PAGE_SIZE });

  if (status === "LoadingFirstPage") return <LoadingList rows={5} label="Loading audit log" />;
  if (results.length === 0) return <EmptyState title="No audit entries yet" />;
  return (
    <div className="flex flex-col gap-3">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>When (UTC)</TableHead>
            <TableHead>Actor</TableHead>
            <TableHead>Action</TableHead>
            <TableHead>Target</TableHead>
            <TableHead>Details</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {results.map((row) => (
            <TableRow key={row._id}>
              <TableCell>{new Date(row.at).toISOString().replace("T", " ").slice(0, 19)}</TableCell>
              <TableCell>{row.actorFirstName ?? "system"}</TableCell>
              <TableCell className="font-medium">{row.action}</TableCell>
              <TableCell>{row.targetType}</TableCell>
              <TableCell className="max-w-xs truncate font-mono text-xs">{formatAuditMetadata(row.metadata)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {status === "CanLoadMore" ? (
        <Button variant="outline" onClick={() => loadMore(PAGE_SIZE)} className="self-start">
          Load more
        </Button>
      ) : null}
    </div>
  );
}
