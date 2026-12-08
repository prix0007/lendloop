import { Suspense } from "react";
import { LoadingList } from "@/components/app/states";
import { TenantGate } from "@/components/app/tenant-gate";

/** FROZEN (Wave 0). Resolves the tenant once; all pages below use useTenant(). */
export default function TenantAppLayout({ children, params }: LayoutProps<"/n/[slug]">) {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-6xl p-6">
          <LoadingList rows={4} label="Loading neighbourhood" />
        </div>
      }
    >
      <ResolvedGate params={params}>{children}</ResolvedGate>
    </Suspense>
  );
}

async function ResolvedGate({ params, children }: Pick<LayoutProps<"/n/[slug]">, "params" | "children">) {
  const { slug } = await params;
  return <TenantGate slug={slug}>{children}</TenantGate>;
}
