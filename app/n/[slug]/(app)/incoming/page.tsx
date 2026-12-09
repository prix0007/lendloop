import { PageHeader } from "@/components/app/page-header";
import { IncomingRequests } from "@/components/lending/incoming-requests";

/** Owner: ui-lending (task 11.3). */
export default function IncomingPage() {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Incoming requests" description="Neighbours asking to borrow your tools. Approve, decline, or mark them returned." />
      <IncomingRequests />
    </div>
  );
}
