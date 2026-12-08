/** Wave 0 route placeholder. Group 16.2 greps for "<RoutePlaceholder": none may remain after integration. */
export function RoutePlaceholder({ route, owner }: { route: string; owner: string }) {
  return (
    <div className="rounded-lg border border-dashed p-8 text-sm text-muted-foreground">
      <p className="font-medium text-foreground">{route}</p>
      <p>Not implemented yet — owned by agent “{owner}”.</p>
    </div>
  );
}
