import type { ReactNode } from "react";

import { cn } from "@/lib/utils";
import { useSource } from "@/features/records/source";
import { useShown } from "@/sync/records/use-records";

/** One part of the overview of a record, with its name and what leads to all of it. */
export const PartOfRecord = ({
  title,
  action,
  className,
  children,
}: {
  title: string;
  action?: ReactNode;
  className?: string;
  children: ReactNode;
}) => (
  <section aria-label={title} className={cn("flex min-w-0 flex-col gap-1", className)}>
    <div className="flex h-6 items-center justify-between gap-2">
      <h3 className="font-semibold">{title}</h3>
      {action}
    </div>
    {children}
  </section>
);
/** Leads to the tab with all of it. */
export const More = ({
  children,
  label,
  go,
}: {
  children: ReactNode;
  /** The same in words that say what it is about. */
  label: string;
  go: () => void;
}) => (
  <button
    type="button"
    aria-label={label}
    onClick={go}
    className="rounded-sm text-text-2 hover:text-foreground max-sm:-my-3 max-sm:min-h-11 max-sm:pl-4"
  >
    {children}
  </button>
);

/** A few records, one below the other, where all of them are drawn. */
export function FewLines({
  label,
  ids,
  line,
}: {
  label: string;
  ids: string[];
  line: (id: string) => ReactNode;
}) {
  useShown(useSource().records, ids);
  return (
    <ul aria-label={label} className="border-t border-hair">
      {ids.map((id) => (
        <li key={id} className="h-(--item-h) border-b border-hair">
          {line(id)}
        </li>
      ))}
    </ul>
  );
}
