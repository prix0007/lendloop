import { PageHeader } from "@/components/app/page-header";
import { MyListings } from "@/components/lending/my-listings";

/** Owner: ui-lending (task 11.2). */
export default function MyListingsPage() {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="My listings" description="The tools you lend. Edit, pause or remove them at any time." />
      <MyListings />
    </div>
  );
}
