import { PageHeader } from "@/components/app/page-header";
import { ToolBrowser } from "@/components/lending/tool-browser";

/** Owner: ui-lending (task 11.1). */
export default function ToolsPage() {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Tools" description="Everything your neighbours are happy to lend." />
      <ToolBrowser />
    </div>
  );
}
