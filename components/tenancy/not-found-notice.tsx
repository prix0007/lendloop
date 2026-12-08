import Link from "next/link";

/**
 * Identical for an unknown slug and a private neighbourhood (spec public-catalog "Private
 * neighbourhood page"): never vary this text by the reason.
 */
export function NeighbourhoodNotFound() {
  return (
    <div role="alert" className="flex flex-col items-center gap-3 rounded-lg border p-10 text-center">
      <h1 className="text-xl font-semibold">Neighbourhood not found</h1>
      <p className="text-sm text-muted-foreground">We couldn&apos;t find a neighbourhood at this address.</p>
      <Link href="/" className="text-sm underline underline-offset-4">
        Back to LendLoop
      </Link>
    </div>
  );
}
