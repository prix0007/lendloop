/** Small accent pill for nav cues. Renders nothing at 0; caps the label at "99+". */
import { Badge } from "@/components/ui/badge";

export function formatCount(n: number): string {
  return n > 99 ? "99+" : String(n);
}

export function CountBadge({ count, noun }: { count: number | undefined; noun: (label: string) => string }) {
  if (!count || count <= 0) return null;
  const label = formatCount(count);
  return (
    <Badge variant="count" aria-label={noun(label)}>
      {label}
    </Badge>
  );
}
