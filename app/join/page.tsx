import { JoinPageContent } from "@/components/tenancy/join-page-content";

/** Shown to signed-in users with no active membership (task 10.2). */
export default function JoinPage() {
  return (
    <main className="mx-auto w-full max-w-xl p-8">
      <JoinPageContent />
    </main>
  );
}
