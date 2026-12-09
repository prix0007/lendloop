import { PageHeader } from "@/components/app/page-header";
import { MyRequests } from "@/components/lending/my-requests";

/** Owner: ui-lending (task 11.3). */
export default function MyRequestsPage() {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="My requests" description="Things you’ve asked to borrow, and where each request stands." />
      <MyRequests />
    </div>
  );
}
