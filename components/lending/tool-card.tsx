import type { ReactNode } from "react";
import { AvailabilityBadge, CATEGORY_LABEL, CONDITION_LABEL, TrustedLenderBadge } from "@/components/app/badges";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import type { ToolCard as ToolCardData } from "@/convex/lib/views";

/** Presentational tool card. All user content is rendered as text (never as HTML). */
export function ToolCardView({ tool, actions }: { tool: ToolCardData; actions?: ReactNode }) {
  return (
    <Card data-testid="tool-card">
      <CardHeader>
        <CardTitle>{tool.name}</CardTitle>
        <div className="flex flex-wrap items-center gap-2">
          <AvailabilityBadge availability={tool.availability} until={tool.onLoanUntil} />
          {tool.ownerTrusted ? <TrustedLenderBadge /> : null}
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-2 text-sm">
        <p className="text-muted-foreground">
          {CATEGORY_LABEL[tool.category] ?? tool.category} · {CONDITION_LABEL[tool.condition] ?? tool.condition}
        </p>
        <p className="whitespace-pre-wrap break-words">{tool.description}</p>
        <p className="text-muted-foreground">{tool.isMine ? "Listed by you" : `Owner: ${tool.ownerFirstName}`}</p>
      </CardContent>
      {actions ? <CardFooter className="gap-2">{actions}</CardFooter> : null}
    </Card>
  );
}
