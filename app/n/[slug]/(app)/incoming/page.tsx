import { IncomingRequests } from "@/components/lending/incoming-requests";

/** Owner: ui-lending (task 11.3). */
export default function IncomingPage() {
  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-4 p-6">
      <h1 className="text-2xl font-semibold">Incoming requests</h1>
      <IncomingRequests />
    </div>
  );
}
