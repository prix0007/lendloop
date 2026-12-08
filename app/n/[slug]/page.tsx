import { RoutePlaceholder } from "@/components/app/placeholder";

/** Owner: ui-public-tenancy (task 10.1). Public catalog: api.tenants.publicCatalog({ slug }). */
export default async function PublicNeighbourhoodPage(_props: PageProps<"/n/[slug]">) {
  return (
    <main className="mx-auto max-w-3xl p-8">
      <RoutePlaceholder route="/n/[slug]" owner="ui-public-tenancy" />
    </main>
  );
}
