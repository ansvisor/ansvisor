import { cn } from '@/lib/utils';

/** The pages of one tab, under it. Padded like the tab above (areaTabClass), so the names line up. */
export function PageTabs<Id extends string>({
  label,
  pages,
  open,
  onOpen,
}: {
  label: string;
  pages: { id: Id; name: string }[];
  open: Id;
  onOpen: (id: Id) => void;
}) {
  return (
    <nav aria-label={label} className="flex flex-wrap gap-x-5 gap-y-1 border-b px-3 text-sm">
      {pages.map(({ id, name }) => (
        <button
          key={id}
          type="button"
          aria-current={open === id ? 'page' : undefined}
          onClick={() => onOpen(id)}
          className={cn(
            '-mb-px cursor-pointer border-b-2 pb-2 transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
            open === id
              ? 'border-gold font-medium text-foreground'
              : 'border-transparent text-muted-foreground hover:text-foreground',
          )}
        >
          {name}
        </button>
      ))}
    </nav>
  );
}
