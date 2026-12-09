/** DESIGN.md "Tool card": a rounded category icon tile. Decorative; the category is also shown as text. */
import { Car, CookingPot, Drill, Hammer, Package, Shovel, SprayCan, Tent, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

const ICONS: Record<string, LucideIcon> = {
  power_tools: Drill,
  hand_tools: Hammer,
  garden: Shovel,
  kitchen: CookingPot,
  camping: Tent,
  cleaning: SprayCan,
  automotive: Car,
  other: Package,
};

export function CategoryIcon({ category, className }: { category: string; className?: string }) {
  const Icon = ICONS[category] ?? Package;
  return (
    <span
      aria-hidden
      className={cn("flex size-10 shrink-0 items-center justify-center rounded-sm bg-primary-soft text-primary", className)}
    >
      <Icon className="size-5" />
    </span>
  );
}
