import { MyRequests } from "@/components/lending/my-requests";

/** Owner: ui-lending (task 11.3). */
export default function MyRequestsPage() {
  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-4 p-6">
      <h1 className="text-2xl font-semibold">My requests</h1>
      <MyRequests />
    </div>
  );
}
