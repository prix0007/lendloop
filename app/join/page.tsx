import { RoutePlaceholder } from "@/components/app/placeholder";

/** Owner: ui-public-tenancy (task 10.2). Shown to signed-in users with no active membership. */
export default function JoinPage() {
  return (
    <main className="mx-auto max-w-xl p-8">
      <RoutePlaceholder route="/join" owner="ui-public-tenancy" />
    </main>
  );
}
