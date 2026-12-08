"use client";
/**
 * Platform-admin user search (the only UI that shows an email, design D21). Debounce-free by design:
 * the query is skipped until the term has at least 2 characters.
 */
import { useQuery } from "convex/react";
import { useState } from "react";
import { api } from "@/convex/_generated/api";
import type { UserSearchRow } from "@/convex/lib/views";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function UserSearch({
  label,
  renderActions,
}: {
  label: string;
  renderActions: (user: UserSearchRow) => React.ReactNode;
}) {
  const [term, setTerm] = useState("");
  const trimmed = term.trim();
  const results = useQuery(api.platform.searchUsers, trimmed.length >= 2 ? { query: trimmed } : "skip");
  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={`search-${label}`}>{label}</Label>
      <Input
        id={`search-${label}`}
        value={term}
        maxLength={100}
        onChange={(e) => setTerm(e.target.value)}
        placeholder="Search by email or first name"
        autoComplete="off"
      />
      {trimmed.length >= 2 && results !== undefined ? (
        results.length === 0 ? (
          <p className="text-sm text-muted-foreground">No users found.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {results.map((u) => (
              <li key={u._id} className="flex items-center justify-between gap-3 rounded-lg border p-2 text-sm">
                <span>
                  {u.firstName} <span className="text-muted-foreground">{u.email}</span>
                  {u.platformAdmin ? <span className="ml-2 text-xs font-medium">Platform admin</span> : null}
                </span>
                {renderActions(u)}
              </li>
            ))}
          </ul>
        )
      ) : null}
    </div>
  );
}
