import { PublicCatalog } from "@/components/tenancy/public-catalog";

/** Public catalog (task 10.1): api.tenants.publicCatalog({ slug }). */
export default async function PublicNeighbourhoodPage({ params }: PageProps<"/n/[slug]">) {
  const { slug } = await params;
  return (
    <main className="mx-auto w-full max-w-3xl p-8">
      <PublicCatalog slug={slug} />
    </main>
  );
}
