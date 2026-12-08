import { ToolBrowser } from "@/components/lending/tool-browser";

/** Owner: ui-lending (task 11.1). */
export default function ToolsPage() {
  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-4 p-6">
      <h1 className="text-2xl font-semibold">Tools</h1>
      <ToolBrowser />
    </div>
  );
}
