import { RedeemInvite } from "@/components/tenancy/redeem-invite";
import { JoinShell } from "@/components/tenancy/join-shell";

/** Invite redemption (task 10.2). The token is only passed to api.invites.redeem. */
export default async function JoinTokenPage({ params }: PageProps<"/join/[token]">) {
  const { token } = await params;
  return (
    <JoinShell>
      <div className="rounded-lg border bg-background p-8 shadow-card">
        <RedeemInvite token={token} />
      </div>
    </JoinShell>
  );
}
