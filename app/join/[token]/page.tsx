import { RedeemInvite } from "@/components/tenancy/redeem-invite";

/** Invite redemption (task 10.2). The token is only passed to api.invites.redeem. */
export default async function JoinTokenPage({ params }: PageProps<"/join/[token]">) {
  const { token } = await params;
  return (
    <main className="mx-auto w-full max-w-xl p-8">
      <RedeemInvite token={token} />
    </main>
  );
}
