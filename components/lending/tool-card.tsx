import type { ReactNode } from "react";
import { AvailabilityBadge, CATEGORY_LABEL, CONDITION_LABEL, TrustedLenderBadge } from "@/components/app/badges";
import { CategoryIcon } from "@/components/app/category-icon";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import type { ToolCard as ToolCardData } from "@/convex/lib/views";

/** Presentational tool card. All user content is rendered as text (never as HTML). */
export function ToolCardView({ tool, actions }: { tool: ToolCardData; actions?: ReactNode }) {
  return (
    <Card data-testid="tool-card" className="h-full hover:shadow-card">
      <CardHeader className="flex items-start gap-3">
        <CategoryIcon category={tool.category} />
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <CardTitle className="text-base leading-snug font-semibold break-words">{tool.name}</CardTitle>
          <p className="text-[13px] text-muted-foreground">
            {CATEGORY_LABEL[tool.category] ?? tool.category} · {CONDITION_LABEL[tool.condition] ?? tool.condition}
          </p>
        </div>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col gap-3 text-sm">
        <div className="flex flex-wrap items-center gap-1.5">
          <AvailabilityBadge availability={tool.availability} until={tool.onLoanUntil} />
          {tool.ownerTrusted ? <TrustedLenderBadge /> : null}
        </div>
        <p className="line-clamp-3 whitespace-pre-wrap break-words text-foreground/85">{tool.description}</p>
        <p className="mt-auto text-[13px] text-muted-foreground">
          {tool.isMine ? "Listed by you" : `Owner: ${tool.ownerFirstName}`}
        </p>
      </CardContent>
      {actions ? <CardFooter className="gap-2">{actions}</CardFooter> : null}
    </Card>
  );
}
