import { MyListings } from "@/components/lending/my-listings";

/** Owner: ui-lending (task 11.2). */
export default function MyListingsPage() {
  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-4 p-6">
      <h1 className="text-2xl font-semibold">My listings</h1>
      <MyListings />
    </div>
  );
}
