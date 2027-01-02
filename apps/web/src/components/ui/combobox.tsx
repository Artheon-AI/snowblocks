import { Combobox as BaseCombobox } from "@base-ui/react/combobox";
import { Check, ChevronDown, Search } from "lucide-react";
import type { ComponentProps, KeyboardEvent, ReactNode } from "react";

import { asList } from "@/lib/press-outside";
import { cn } from "@/lib/utils";

export type Item = {
  value: string;
  label: string;
  /** Stands before the label. */
  mark?: ReactNode;
  /** Stands after it. */
  note?: string | undefined;
};
export const ComboboxRoot = BaseCombobox.Root;
export const ComboboxTrigger = BaseCombobox.Trigger;

/** Around the field at the top of a list, in which somebody types what they look for. */
export const ListSearch = ({
  isSeen = true,
  children,
}: {
  /** A short list does not need it. It has the keyboard all the same, for whoever types. */
  isSeen?: boolean;
  children: ReactNode;
}) => (
  <div
    className={
      isSeen
        ? "surface-field m-1 flex h-(--ctl) shrink-0 items-center gap-2 rounded-lg px-2 max-sm:h-11"
        : "sr-only"
    }
  >
    <Search aria-hidden className="size-3.5 shrink-0 text-icon" />
    {children}
  </div>
);
export const listSearch =
  "min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-text-3 sm:text-[length:inherit]";

/** The list of a choice, with a search at its top. */
export function ComboboxList({
  search,
  placeholder = search,
  empty = "No matches",
  status,
  footer,
  align,
  isShort = false,
  className,
  onKeyDown,
  ...props
}: {
  /** What the search is for. */
  search: string;
  /** What stands in it, if that is shorter. */
  placeholder?: string;
  empty?: string | undefined;
  /** Stands below the list. */
  status?: ReactNode;
  /** What else can be done, at the end. */
  footer?: ReactNode;
  align: "start" | "end";
  /** So few that nobody needs to see the search. */
  isShort?: boolean;
  className?: string | undefined;
  /** A key in the search. */
  onKeyDown?: (event: KeyboardEvent & { preventBaseUIHandler: () => void }) => void;
} & Omit<ComponentProps<typeof BaseCombobox.Popup>, "className" | "onKeyDown">) {
  const field = (
    <BaseCombobox.Input
      aria-label={search}
      placeholder={placeholder}
      {...(onKeyDown && { onKeyDown })}
      inputMode={isShort ? "none" : "text"}
      className={listSearch}
    />
  );
  return (
    <BaseCombobox.Portal>
      <BaseCombobox.Positioner align={align} sideOffset={4} collisionPadding={8} className="z-50">
        <BaseCombobox.Popup
          ref={asList}
          className={cn(
            "surface-pop flex max-h-[min(22rem,var(--available-height))] w-[max(18rem,var(--anchor-width))] max-w-(--available-width) flex-col rounded-xl p-1 outline-none data-open:pop-in",
            className,
          )}
          {...props}
        >
          <ListSearch isSeen={!isShort}>{field}</ListSearch>
          <BaseCombobox.Empty className="p-3 text-text-2 empty:hidden">{empty}</BaseCombobox.Empty>
          <BaseCombobox.List className="min-h-0 scroll-py-1 overflow-y-auto overscroll-contain p-1 data-empty:hidden">
            {(item: Item) => (
              <BaseCombobox.Item
                key={item.value}
                value={item}
                className="flex min-h-(--row-h) cursor-pointer items-center gap-2 rounded-md px-2 outline-none select-none data-highlighted:bg-(--wash-on) max-sm:min-h-11"
              >
                {item.mark}
                <span className="min-w-0 wrap-anywhere">{item.label}</span>
                {item.note && (
                  <span className="min-w-0 flex-1 truncate text-text-3">{item.note}</span>
                )}
                <BaseCombobox.ItemIndicator
                  render={<Check aria-hidden className="ml-auto size-4 shrink-0" />}
                />
              </BaseCombobox.Item>
            )}
          </BaseCombobox.List>
          {status && (
            <p
              role="status"
              className="-mx-1 border-t border-hair px-3 pt-2 pb-1 text-pretty text-text-2"
            >
              {status}
            </p>
          )}
          {footer && <div className="-mx-1 border-t border-hair px-1 pt-1">{footer}</div>}
        </BaseCombobox.Popup>
      </BaseCombobox.Positioner>
    </BaseCombobox.Portal>
  );
}

/** Chooses one of many. It looks like a `Select`, and a search in its list finds the right one. */
export function Combobox({
  items,
  value,
  choose,
  search,
  readOnly,
  disabled = false,
  placeholder,
  className,
  ...trigger
}: {
  items: Item[];
  value: string;
  choose: (value: string) => void;
  /** What the search in the list is for. */
  search: string;
  readOnly: boolean;
  /** For whoever only sees what is chosen. */
  disabled?: boolean;
  /** Stands there while nothing is chosen. */
  placeholder?: string;
  className?: string;
  "data-add"?: string;
  "aria-labelledby": string;
  "aria-busy": boolean;
}) {
  const chosen = items.find((item) => item.value === value) ?? {
    value,
    label: placeholder ?? value,
  };
  return (
    <ComboboxRoot
      items={items}
      value={chosen}
      isItemEqualToValue={(a, b) => a.value === b.value}
      {...{ readOnly, disabled }}
      autoHighlight
      onValueChange={(next) => {
        if (next && next.value !== value) choose(next.value);
      }}
    >
      <ComboboxTrigger
        data-slot="combobox-trigger"
        className={cn(
          "flex h-(--ctl) min-w-32 cursor-pointer items-center justify-between gap-1.5 rounded-lg border border-hair-2 bg-card pr-2 pl-2.5 text-left whitespace-nowrap shadow-(--sh-card) select-none hover:bg-(--card-hover) aria-busy:cursor-wait data-disabled:pointer-events-none data-disabled:opacity-50 max-sm:h-11",
          className,
        )}
        {...trigger}
      >
        <span className={cn("min-w-0 truncate", !value && "text-text-2")}>
          <BaseCombobox.Value />
        </span>
        <BaseCombobox.Icon render={<ChevronDown className="size-3.5 shrink-0 text-icon" />} />
      </ComboboxTrigger>
      <ComboboxList align="end" search={search} aria-labelledby={trigger["aria-labelledby"]} />
    </ComboboxRoot>
  );
}
