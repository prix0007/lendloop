import { JoinPageContent } from "@/components/tenancy/join-page-content";
import { JoinShell } from "@/components/tenancy/join-shell";

/** Shown to signed-in users with no active membership (task 10.2). */
export default function JoinPage() {
  return (
    <JoinShell>
      <JoinPageContent />
    </JoinShell>
  );
}
