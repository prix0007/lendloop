import { RoutePlaceholder } from "@/components/app/placeholder";

/** Owner: ui-public-tenancy (task 10.2). Redeems api.invites.redeem({ token }). */
export default async function JoinTokenPage(_props: PageProps<"/join/[token]">) {
  return (
    <main className="mx-auto max-w-xl p-8">
      <RoutePlaceholder route="/join/[token]" owner="ui-public-tenancy" />
    </main>
  );
}
