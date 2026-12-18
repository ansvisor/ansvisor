import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

/** One of Portfolio's cards: a figure, its title and a line under it. */
export function SummaryCard({
  title,
  value,
  sub,
}: {
  title: string;
  value: string;
  sub: React.ReactNode;
}) {
  return (
    <Card data-slot="portfolio-card">
      <CardHeader className="pb-1">
        <CardTitle className="text-xs font-medium text-muted-foreground">{title}</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="text-3xl font-bold tabular-nums">{value}</div>
        <div className="mt-1 text-xs text-muted-foreground">{sub}</div>
      </CardContent>
    </Card>
  );
}
