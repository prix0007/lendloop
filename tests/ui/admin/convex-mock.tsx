/**
 * Test double for convex/react. Query results are keyed by "module:function" (e.g. "members:list").
 * A value that is an Error is thrown (as real Convex does for a failed query). Mutations are spies.
 */
import { getFunctionName } from "convex/server";
import type { ReactNode } from "react";
import { vi } from "vitest";
import { TenantProvider } from "@/components/app/tenant-context";
import type { Id } from "@/convex/_generated/dataModel";
import type { TenantContext } from "@/convex/lib/views";

export const queryResults = new Map<string, unknown>();
export const paginated = new Map<string, { results: unknown[]; status: string }>();
export const queryCalls: string[] = [];
export const mutations = new Map<string, ReturnType<typeof vi.fn>>();
export const loadMore = vi.fn();
export const authState = { isAuthenticated: true, isLoading: false };

export function resetConvexMock() {
  queryResults.clear();
  paginated.clear();
  queryCalls.length = 0;
  mutations.clear();
  loadMore.mockReset();
  authState.isAuthenticated = true;
  authState.isLoading = false;
}

export function mutationSpy(name: string) {
  let spy = mutations.get(name);
  if (!spy) {
    spy = vi.fn().mockResolvedValue(null);
    mutations.set(name, spy);
  }
  return spy;
}

export const convexReactMock = {
  useQuery: (ref: Parameters<typeof getFunctionName>[0], args: unknown) => {
    if (args === "skip") return undefined;
    const name = getFunctionName(ref);
    queryCalls.push(name);
    const value = queryResults.get(name);
    if (value instanceof Error) throw value;
    return value;
  },
  usePaginatedQuery: (ref: Parameters<typeof getFunctionName>[0]) => {
    const name = getFunctionName(ref);
    queryCalls.push(name);
    const p = paginated.get(name);
    return { results: p?.results ?? [], status: p?.status ?? "LoadingFirstPage", loadMore, isLoading: false };
  },
  useMutation: (ref: Parameters<typeof getFunctionName>[0]) => mutationSpy(getFunctionName(ref)),
  useConvexAuth: () => authState,
};

export const TENANT_ID = "tenant1" as Id<"tenants">;

export function tenantFixture(over: Partial<TenantContext> = {}): TenantContext {
  return {
    _id: TENANT_ID,
    slug: "elm",
    name: "Elm Street",
    publicCatalog: false,
    viewerRole: "admin",
    oversight: false,
    trustedLender: false,
    ...over,
  };
}

export function InTenant({ children, tenant }: { children: ReactNode; tenant?: Partial<TenantContext> }) {
  return <TenantProvider value={tenantFixture(tenant)}>{children}</TenantProvider>;
}
