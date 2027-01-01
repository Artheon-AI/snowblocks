import type { LucideIcon } from "lucide-react";
import { createContext, use, type ComponentType } from "react";

import { cn } from "@/lib/utils";

/** How the records of a kind look. The block that has them says it. */
export type KindLook = {
  /** What several of them are called. One of them is called like the kind. */
  many: string;
  /** Stands for the kind, also beside a field that leads to one. */
  icon: LucideIcon;
  /** The same beside a field that can lead to several. */
  several?: LucideIcon;
  /** The shape of the mark of one. */
  shape?: string;
  /** Its icon stands in the mark, and not the first letter of a name. */
  isSign?: boolean;
  /** The icon is all of the mark, for something that is no company, person or deal of its own. */
  isBare?: boolean;
  /** Why a value of one had to stay while something else in the block still depends on it. */
  holds?: string;
  /** Why one had to stay that was added, because others are about it since. */
  about?: string;
  /** One is somebody, whom the texts of others can name. */
  isPerson?: boolean;
  /** What a message says of one that somebody deleted, instead of "is in the trash". */
  gone?: string;
  /** Ends the sentence that one is in the trash with what stays without it. */
  Stays?: ComponentType<{ id: string }>;
};
/** By the kind. */
export const KindLooks = createContext<Record<string, KindLook>>({});
export const useLook = (kind: string | undefined) => use(KindLooks)[kind ?? ""];
/** How any of the kinds looks. */
export function useLooks() {
  const looks = use(KindLooks);
  return (kind: string) => looks[kind];
}
/** Says how many of a kind these are, such as "2 deals". */
export function useCounts() {
  const looks = use(KindLooks);
  return (kind: string, count: number) =>
    `${count.toLocaleString("en")} ${count === 1 ? kind : (looks[kind]?.many.toLowerCase() ?? "records")}`;
}
/** The place of each kind among the others. One that nobody knows comes last. */
export function useKindOrder() {
  const all = Object.keys(use(KindLooks));
  return (kind: string) => (all.indexOf(kind) + all.length + 1) % (all.length + 1);
}
export function useCount(kind: string) {
  const counted = useCounts();
  return (count: number) => counted(kind, count);
}

/** Stands for somebody whom only the next save adds, where that is said beside it. */
export function NewMark({ kind }: { kind: string }) {
  const { icon: Icon } = useLook(kind) ?? {};
  return (
    <span aria-hidden className="grid size-5 shrink-0 place-items-center text-icon">
      {Icon && <Icon className="size-3.5" />}
    </span>
  );
}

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
  const { icon: Icon, shape, isSign, isBare } = useLook(kind) ?? {};
  const [first] = letters.segment(name ?? "");
  return (
    <span
      aria-hidden
      className={cn(
        "grid size-5 shrink-0 place-items-center text-[10px] leading-none font-medium uppercase",
        isBare
          ? "text-icon"
          : isSign
            ? "border border-hair-2 bg-card text-icon"
            : "bg-(--wash-press) text-foreground",
        shape,
        className,
      )}
    >
      {(isSign || isBare) && Icon ? <Icon className="size-[58%]" /> : first?.segment}
    </span>
  );
}
