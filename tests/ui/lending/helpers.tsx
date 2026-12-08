/**
 * Shared test doubles for the lending UI. Each test file wires them with:
 *   vi.mock("convex/react", async () => (await import("./helpers")).convexReactMock());
 *   vi.mock("@/components/app/tenant-context", async () => (await import("./helpers")).tenantMock());
 *   vi.mock("@/components/loans/loan-activity", async () => (await import("./helpers")).loanActivityMock());
 *   vi.mock("sonner", async () => (await import("./helpers")).sonnerMock());
 */
import { getFunctionName } from "convex/server";

export const state = {
  /** function name ("tools:list") -> value returned by useQuery */
  queries: {} as Record<string, unknown>,
  /** every useQuery call: [name, args] */
  queryCalls: [] as Array<[string, unknown]>,
  /** function name -> mutation implementation */
  mutations: {} as Record<string, (args: unknown) => Promise<unknown>>,
  /** every mutation call: [name, args] */
  mutationCalls: [] as Array<[string, unknown]>,
  toasts: { success: [] as string[], error: [] as string[] },
};

export function resetState() {
  state.queries = {};
  state.queryCalls = [];
  state.mutations = {};
  state.mutationCalls = [];
  state.toasts = { success: [], error: [] };
}

export function convexReactMock() {
  return {
    useQuery: (ref: Parameters<typeof getFunctionName>[0], args: unknown) => {
      const name = getFunctionName(ref);
      state.queryCalls.push([name, args]);
      return state.queries[name];
    },
    useMutation: (ref: Parameters<typeof getFunctionName>[0]) => {
      const name = getFunctionName(ref);
      return async (args: unknown) => {
        state.mutationCalls.push([name, args]);
        const impl = state.mutations[name];
        return impl ? impl(args) : null;
      };
    },
  };
}

export const TENANT_ID = "tenant1";

export function tenantMock() {
  return {
    useTenant: () => ({
      _id: TENANT_ID,
      tenantId: TENANT_ID,
      slug: "oak",
      name: "Oak Street",
      isAdmin: false,
      href: (p: string) => `/n/oak${p}`,
    }),
  };
}

export function loanActivityMock() {
  return {
    LoanActivity: ({ loanId }: { loanId: string }) => <div data-testid="loan-activity">{loanId}</div>,
  };
}

export function sonnerMock() {
  return {
    toast: {
      success: (m: string) => state.toasts.success.push(m),
      error: (m: string) => state.toasts.error.push(m),
    },
  };
}

export function lastCall(name: string) {
  const calls = state.mutationCalls.filter(([n]) => n === name);
  return calls[calls.length - 1]?.[1];
}

