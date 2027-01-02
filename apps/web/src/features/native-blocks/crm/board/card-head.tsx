import type { KeyboardEvent, MouseEvent, PointerEvent, ReactNode } from "react";

import { Checkbox } from "@/components/ui/checkbox";
import { BesideButton } from "@/features/records/beside-button";
import type { RecordKind } from "@/lib/place";
import { cn } from "@/lib/utils";
import type { Option, Query } from "@/sync/records/types";
import { CardMenu } from "./card-menu";

/** What only the pointer or the keyboard brings. */
export const isOnlyHere =
  "opacity-0 group-focus-visible/card:opacity-100 group-has-focus-visible/card:opacity-100 group-hover/card:opacity-100 has-aria-expanded:opacity-100";

/** What somebody does with a card. These functions stay the same, so only what changed is drawn. */
export type Acts = {
  press: (event: MouseEvent, id: string) => void;
  key: (event: KeyboardEvent, id: string) => void;
  focus: (id: string) => void;
  tick: (id: string) => void;
  beside: (id: string) => void;
  /** It can be the start of a drag. */
  hold: (event: PointerEvent<HTMLElement>, id: string) => void;
};
export type CardProps = {
  kind: RecordKind;
  id: string;
  stage: Option;
  /** The board that somebody goes through who opens it. */
  from: Query;
  /** The fields that it shows. */
  shows: readonly string[];
  /** The side view shows it. */
  isOpened: boolean;
  /** There is room beside the board. */
  hasSide: boolean;
  /** Whoever only looks has nothing to tick. */
  canTick: boolean;
  isTicked: boolean;
  /** Some card is ticked, so each shows its box. */
  isTicking: boolean;
  /** It was moved just now, and lights up. */
  isLanded: boolean;
  acts: Acts;
};

/** The mark of a card, or the box to tick it in the same place. */
export const MarkOrTick = ({
  id,
  name,
  canTick,
  isTicked,
  isTicking,
  acts,
  children,
}: Pick<CardProps, "id" | "canTick" | "isTicked" | "isTicking" | "acts"> & {
  name: string;
  children: ReactNode;
}) => (
  <span data-pressed-alone="" className="relative grid size-5 shrink-0 place-items-center">
    <span
      className={cn(
        canTick &&
          (isTicked || isTicking
            ? "opacity-0"
            : "pointer-fine:group-focus-visible/card:opacity-0 pointer-fine:group-has-focus-visible/card:opacity-0 pointer-fine:group-hover/card:opacity-0"),
      )}
    >
      {children}
    </span>
    {canTick && (
      <span
        className={cn(
          "absolute inset-0 grid place-items-center",
          !isTicked && !isTicking && [isOnlyHere, "pointer-coarse:hidden"],
        )}
      >
        <Checkbox
          checked={isTicked}
          tabIndex={-1}
          aria-label={`Select ${name}`}
          onClick={(event) => event.stopPropagation()}
          onCheckedChange={() => acts.tick(id)}
        />
      </span>
    )}
  </span>
);

/** The ways from a card to its record. */
export const Ways = ({
  kind,
  id,
  from,
  name,
  hasSide,
  isOpened,
  acts,
}: Pick<CardProps, "kind" | "id" | "from" | "hasSide" | "isOpened" | "acts"> & {
  name: string;
}) => (
  <span
    className={cn(
      "absolute -right-1.5 flex rounded-md bg-card group-data-on/card:bg-(--card-hover) group-data-ticked/card:bg-(--card-hover)",
      // A finger has nothing that it only points at, so there they stay.
      "max-sm:static max-sm:-mr-1.5 max-sm:ml-1 max-sm:bg-transparent max-sm:opacity-100 pointer-coarse:static pointer-coarse:-mr-1.5 pointer-coarse:ml-1 pointer-coarse:bg-transparent pointer-coarse:opacity-100",
      isOnlyHere,
    )}
  >
    {hasSide && <BesideButton {...{ name }} isOpen={isOpened} press={() => acts.beside(id)} />}
    <CardMenu {...{ kind, id, from, name }} />
  </span>
);

/** A card whose record is not read yet. */
export const Loading = () => (
  <span className="flex h-26 flex-col gap-3" aria-label="Loading…">
    <span className="skeleton h-3 w-32 rounded-xs" />
    <span className="skeleton h-3 w-24 rounded-xs" />
  </span>
);
