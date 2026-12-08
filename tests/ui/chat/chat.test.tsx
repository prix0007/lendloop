import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { getFunctionName } from "convex/server";

const mocks = vi.hoisted(() => ({
  queries: {} as Record<string, unknown>,
  paginated: { results: [] as unknown[], status: "Exhausted", loadMore: vi.fn() },
  paginatedError: null as unknown,
  mutations: {} as Record<string, ReturnType<typeof vi.fn>>,
}));

vi.mock("convex/react", () => ({
  useQuery: (ref: unknown, args: unknown) => {
    if (args === "skip") return undefined;
    return mocks.queries[fnName(ref)];
  },
  usePaginatedQuery: () => {
    if (mocks.paginatedError) throw mocks.paginatedError;
    return mocks.paginated;
  },
  useMutation: (ref: unknown) => {
    const n = fnName(ref);
    mocks.mutations[n] ??= vi.fn().mockResolvedValue(null);
    return mocks.mutations[n];
  },
}));
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams("c=conv1"),
  useRouter: () => ({ replace: vi.fn() }),
  usePathname: () => "/n/x/chat",
}));

function fnName(ref: unknown): string {
  return getFunctionName(ref as never);
}

import { TenantProvider } from "@/components/app/tenant-context";
import { UnreadBadge } from "@/components/chat/unread-badge";
import { ConversationList } from "@/components/chat/conversation-list";
import { ConversationView } from "@/components/chat/conversation-view";
import { ModerationQueue } from "@/components/chat/moderation-queue";
import { Composer } from "@/components/chat/composer";
import { ConvexError } from "convex/values";
import { act } from "@testing-library/react";
import { ChatPageClient } from "@/components/chat/chat-page-client";
import type { Id } from "@/convex/_generated/dataModel";

const tid = "t1" as Id<"tenants">;
const cid = "conv1" as Id<"conversations">;
function wrap(ui: ReactNode, role: "member" | "admin" = "member") {
  return render(
    <TenantProvider
      value={{ _id: tid, slug: "x", name: "X", publicCatalog: false, viewerRole: role, oversight: false, trustedLender: false }}
    >
      {ui}
    </TenantProvider>,
  );
}
const row = (over: Record<string, unknown> = {}) => ({
  _id: cid, kind: "loan", title: "Ladder", loanId: null, otherUserId: null,
  lastMessageAt: 1, unread: 0, readOnly: false, blocked: false, blockedByMe: false, ...over,
});
const msg = (over: Record<string, unknown> = {}) => ({
  _id: "m1", authorId: "u2", authorFirstName: "Bea", body: "hello", createdAt: 1, state: "visible", isMine: false, ...over,
});

afterEach(cleanup);
beforeEach(() => {
  mocks.queries = {};
  mocks.paginated = { results: [], status: "Exhausted", loadMore: vi.fn() };
  mocks.mutations = {};
  mocks.paginatedError = null;
});

describe("UnreadBadge", () => {
  it("renders nothing at 0 and while loading", () => {
    mocks.queries["chat:unreadTotal"] = 0;
    const { container } = render(<UnreadBadge tenantId={tid} />);
    expect(container).toBeEmptyDOMElement();
    mocks.queries["chat:unreadTotal"] = undefined;
    const r2 = render(<UnreadBadge tenantId={tid} />);
    expect(r2.container).toBeEmptyDOMElement();
  });
  it("shows the count and caps at 99+", () => {
    mocks.queries["chat:unreadTotal"] = 2;
    render(<UnreadBadge tenantId={tid} />);
    expect(screen.getByLabelText("2 unread messages")).toHaveTextContent("2");
  });
  it("caps display", () => {
    mocks.queries["chat:unreadTotal"] = 150;
    render(<UnreadBadge tenantId={tid} />);
    expect(screen.getByText("99+")).toBeInTheDocument();
  });
});

describe("ConversationList", () => {
  it("shows loading, empty and rows with unread badges", async () => {
    const onSelect = vi.fn();
    const { unmount } = wrap(<ConversationList selectedId={null} onSelect={onSelect} />);
    expect(screen.getByRole("status", { name: "Loading conversations" })).toBeInTheDocument();
    unmount();

    mocks.queries["chat:listConversations"] = [];
    const e = wrap(<ConversationList selectedId={null} onSelect={onSelect} />);
    expect(screen.getByText("No conversations yet")).toBeInTheDocument();
    e.unmount();

    mocks.queries["chat:listConversations"] = [
      row({ _id: "a", kind: "channel", title: "Neighbourhood channel", unread: 3 }),
      row({ _id: "b", kind: "dm", title: "Bea", unread: 120 }),
    ];
    wrap(<ConversationList selectedId={null} onSelect={onSelect} />);
    expect(screen.getByLabelText("3 unread")).toBeInTheDocument();
    expect(screen.getByLabelText("99+ unread")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Bea/ }));
    expect(onSelect).toHaveBeenCalledWith("b");
  });
});

describe("ConversationView", () => {
  it("renders hostile markup as literal text (XSS)", () => {
    const payload = "<img src=x onerror=alert(1)>";
    mocks.queries["chat:listConversations"] = [row()];
    mocks.paginated.results = [msg({ body: payload })];
    const { container } = wrap(<ConversationView conversationId={cid} />);
    expect(screen.getByTestId("message-body").textContent).toBe(payload);
    expect(container.querySelector("img")).toBeNull();
  });

  it("shows placeholders for hidden and deleted messages, oldest first", () => {
    mocks.queries["chat:listConversations"] = [row()];
    mocks.paginated.results = [
      msg({ _id: "m3", state: "deleted", body: "" }),
      msg({ _id: "m2", state: "hidden", body: "" }),
      msg({ _id: "m1", body: "first" }),
    ];
    wrap(<ConversationView conversationId={cid} />);
    const items = within(screen.getByRole("list", { name: "Messages" })).getAllByRole("listitem");
    expect(items[0]).toHaveTextContent("first");
    expect(items[1]).toHaveTextContent("Message removed by a moderator");
    expect(items[2]).toHaveTextContent("Message deleted");
  });

  it("sends a trimmed message, shows the length counter and clears the draft", async () => {
    mocks.queries["chat:listConversations"] = [row()];
    wrap(<ConversationView conversationId={cid} />);
    const box = screen.getByRole("textbox", { name: "Message" });
    fireEvent.change(box, { target: { value: "  hi there " } });
    expect(screen.getByText("11/2000")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() => expect(mocks.mutations["chat:send"]).toHaveBeenCalledWith({ tenantId: tid, conversationId: cid, body: "hi there" }));
    await waitFor(() => expect(box).toHaveValue(""));
  });

  it("disables send for empty and over-long input", async () => {
    mocks.queries["chat:listConversations"] = [row()];
    wrap(<ConversationView conversationId={cid} />);
    const send = screen.getByRole("button", { name: "Send" });
    expect(send).toBeDisabled();
    const box = screen.getByRole("textbox", { name: "Message" });
    fireEvent.change(box, { target: { value: "x".repeat(2001) } });
    expect(send).toBeDisabled();
    expect(screen.getByText("2001/2000")).toBeInTheDocument();
  });

  it("is read-only for closed loan threads and blocked DMs", () => {
    mocks.queries["chat:listConversations"] = [row({ readOnly: true })];
    const a = wrap(<ConversationView conversationId={cid} />);
    expect(screen.getByText(/read-only/)).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).toBeNull();
    a.unmount();
    mocks.queries["chat:listConversations"] = [row({ kind: "dm", otherUserId: "u2", blocked: true, blockedByMe: true })];
    const b = wrap(<ConversationView conversationId={cid} />);
    expect(screen.getByText(/blocked/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Unblock" })).toBeInTheDocument();
    b.unmount();
    // Blocked by the other party: no Unblock action, only an explanation.
    mocks.queries["chat:listConversations"] = [row({ kind: "dm", otherUserId: "u2", blocked: true, blockedByMe: false })];
    wrap(<ConversationView conversationId={cid} />);
    expect(screen.queryByRole("button", { name: "Unblock" })).toBeNull();
    expect(screen.getByText("You can't message this person")).toBeInTheDocument();
  });

  it("marks the conversation read when it has unread messages", async () => {
    mocks.queries["chat:listConversations"] = [row({ unread: 2 })];
    wrap(<ConversationView conversationId={cid} />);
    await waitFor(() => expect(mocks.mutations["chat:markRead"]).toHaveBeenCalledWith({ tenantId: tid, conversationId: cid }));
  });

  it("blocks the other member in a DM", async () => {
    mocks.queries["chat:listConversations"] = [row({ kind: "dm", otherUserId: "u2" })];
    wrap(<ConversationView conversationId={cid} />);
    fireEvent.click(screen.getByRole("button", { name: "Block" }));
    await waitFor(() => expect(mocks.mutations["chat:block"]).toHaveBeenCalledWith({ tenantId: tid, userId: "u2" }));
  });

  it("deletes own message after confirmation", async () => {
    mocks.queries["chat:listConversations"] = [row()];
    mocks.paginated.results = [msg({ isMine: true })];
    wrap(<ConversationView conversationId={cid} />);
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    await screen.findByText("Delete this message?");
    fireEvent.click(screen.getAllByRole("button", { name: "Delete" }).at(-1)!);
    await waitFor(() => expect(mocks.mutations["chat:deleteOwn"]).toHaveBeenCalledWith({ tenantId: tid, messageId: "m1" }));
  });

  it("explains admin access before reporting, then reports", async () => {
    mocks.queries["chat:listConversations"] = [row()];
    mocks.paginated.results = [msg()];
    wrap(<ConversationView conversationId={cid} />);
    fireEvent.click(screen.getByRole("button", { name: "Report" }));
    expect(await screen.findByText(/admins can read this conversation|admins to read this conversation|admins read this conversation/i)).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole("button", { name: "Report" }).at(-1)!);
    await waitFor(() => expect(mocks.mutations["chat:report"]).toHaveBeenCalledWith({ tenantId: tid, messageId: "m1" }));
  });

  it("does not offer report/delete on someone else's delete or own report", () => {
    mocks.queries["chat:listConversations"] = [row()];
    mocks.paginated.results = [msg({ isMine: true })];
    wrap(<ConversationView conversationId={cid} />);
    expect(screen.queryByRole("button", { name: "Report" })).toBeNull();
  });
});

describe("ModerationQueue", () => {
  it("renders nothing for non-admins", () => {
    const { container } = wrap(<ModerationQueue />, "member");
    expect(container).toBeEmptyDOMElement();
  });
  it("lists reported messages as text and hides after confirmation", async () => {
    mocks.queries["chat:listReported"] = [
      { messageId: "m9", conversationId: cid, conversationKind: "dm", authorFirstName: "Al", body: "<b>bad</b>", createdAt: 1, hidden: false },
    ];
    const { container } = wrap(<ModerationQueue />, "admin");
    expect(screen.getByText("<b>bad</b>")).toBeInTheDocument();
    expect(container.querySelector("b")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Hide" }));
    fireEvent.click(screen.getAllByRole("button", { name: "Hide" }).at(-1)!);
    await waitFor(() => expect(mocks.mutations["chat:hide"]).toHaveBeenCalledWith({ tenantId: tid, messageId: "m9" }));
  });
  it("shows an empty state", () => {
    mocks.queries["chat:listReported"] = [];
    wrap(<ModerationQueue />, "admin");
    expect(screen.getByText("No reported messages")).toBeInTheDocument();
  });
});

describe("ChatPageClient", () => {
  it("opens the conversation named by ?c=", () => {
    mocks.queries["chat:listConversations"] = [row()];
    mocks.paginated.results = [msg()];
    wrap(<ChatPageClient />);
    expect(screen.getByRole("region", { name: "Ladder" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Moderation" })).toBeNull();
  });
  it("offers the moderation tab to admins", async () => {
    mocks.queries["chat:listConversations"] = [row()];
    mocks.queries["chat:listReported"] = [];
    wrap(<ChatPageClient />, "admin");
    fireEvent.click(screen.getByRole("button", { name: "Moderation" }));
    expect(screen.getByText("No reported messages")).toBeInTheDocument();
  });
});

describe("Composer rate limit", () => {
  it("clears the client limit once the window expires", async () => {
    vi.useFakeTimers();
    try {
      const onSend = vi.fn().mockResolvedValue(true);
      render(<Composer disabledReason={null} onSend={onSend} pending={false} />);
      const box = screen.getByLabelText("Message");
      for (let i = 0; i < 30; i++) {
        fireEvent.change(box, { target: { value: `m${i}` } });
        await act(async () => {
          fireEvent.submit(box.closest("form")!);
        });
      }
      fireEvent.change(box, { target: { value: "more" } });
      expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();
      expect(screen.getByRole("alert")).toBeInTheDocument();
      await act(async () => {
        vi.advanceTimersByTime(60_001);
      });
      fireEvent.change(box, { target: { value: "again" } });
      expect(screen.getByRole("button", { name: "Send" })).toBeEnabled();
      expect(screen.queryByRole("alert")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("ChatPageClient error handling", () => {
  it("shows not-found for an inaccessible conversation without crashing the page", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.queries["chat:listConversations"] = [];
    mocks.paginatedError = new ConvexError({ code: "NOT_FOUND", message: "nope" });
    wrap(<ChatPageClient />);
    expect(screen.getByRole("heading", { name: "Chat" })).toBeInTheDocument();
    expect(screen.getByText("This resource was not found.")).toBeInTheDocument();
    spy.mockRestore();
  });
});
