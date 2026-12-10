import { PublicCatalog } from "@/components/tenancy/public-catalog";
import { JoinShell } from "@/components/tenancy/join-shell";

/** Public catalog (task 10.1): api.tenants.publicCatalog({ slug }). */
export default async function PublicNeighbourhoodPage({ params }: PageProps<"/n/[slug]">) {
  const { slug } = await params;
  return (
    <JoinShell wide>
      <PublicCatalog slug={slug} />
    </JoinShell>
  );
}
