import { Separator } from '@/components/ui/separator';

/** A centred word between two rules, e.g. "or". */
export function OrDivider({ label }: { label: string }) {
  return (
    <div className="flex items-center gap-3.5">
      <Separator className="flex-1" />
      <span className="text-sm text-muted-foreground">{label}</span>
      <Separator className="flex-1" />
    </div>
  );
}
