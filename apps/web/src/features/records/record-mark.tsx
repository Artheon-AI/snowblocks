import type { LucideIcon } from "lucide-react";
import { createContext, use } from "react";

import { cn } from "@/lib/utils";

/** How the records of a kind look. The block that has them says it. */
export type KindLook = {
  /** Stands for the kind, also beside a field that leads to one. */
  icon: LucideIcon;
  /** The shape of the mark of one. */
  shape: string;
  /** Its icon stands in the mark, and not the first letter of a name. */
  isSign?: boolean;
};
/** By the kind. */
export const KindLooks = createContext<Record<string, KindLook>>({});
export const useLook = (kind: string | undefined) => use(KindLooks)[kind ?? ""];

const letters = new Intl.Segmenter();

/** Stands for a record where its name is beside it. */
export function RecordMark({
  kind,
  name,
  className,
}: {
  kind: string;
  /** Missing until it is read. */
  name: string | undefined;
  className?: string;
}) {
  const { icon: Icon, shape, isSign } = useLook(kind) ?? {};
  const [first] = letters.segment(name ?? "");
  return (
    <span
      aria-hidden
      className={cn(
        "grid size-5 shrink-0 place-items-center bg-(--wash-press) text-[10px] leading-none font-medium text-foreground uppercase",
        shape,
        className,
      )}
    >
      {isSign && Icon ? <Icon className="size-[60%]" /> : first?.segment}
    </span>
  );
}
