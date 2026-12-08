import { RoutePlaceholder } from "@/components/app/placeholder";

/** Owner: ui-public-tenancy (task 10.1). Spec public-catalog. */
export default function LandingPage() {
  return (
    <main className="mx-auto max-w-3xl p-8">
      <h1 className="text-3xl font-semibold">LendLoop</h1>
      <RoutePlaceholder route="/" owner="ui-public-tenancy" />
    </main>
  );
}
