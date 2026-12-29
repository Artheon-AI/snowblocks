import { Combobox as BaseCombobox } from "@base-ui/react/combobox";
import { Check, ChevronDown } from "lucide-react";
import type { ComponentProps, KeyboardEvent, ReactNode } from "react";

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

/** The list of a choice, with a search at its top. */
export function ComboboxList({
  search,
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
  empty?: string | undefined;
  /** Stands below the list. */
  status?: ReactNode;
  /** What else can be done, at the end. */
  footer?: ReactNode;
  align: "start" | "end";
  /** So few that nobody needs the search, which has the keyboard all the same. */
  isShort?: boolean;
  className?: string | undefined;
  /** A key in the search. */
  onKeyDown?: (event: KeyboardEvent & { preventBaseUIHandler: () => void }) => void;
} & Omit<ComponentProps<typeof BaseCombobox.Popup>, "className" | "onKeyDown">) {
  return (
    <BaseCombobox.Portal>
      <BaseCombobox.Positioner align={align} sideOffset={4} collisionPadding={8} className="z-50">
        <BaseCombobox.Popup
          className={cn(
            "surface-pop flex max-h-[min(22rem,var(--available-height))] w-[max(18rem,var(--anchor-width))] max-w-(--available-width) flex-col rounded-xl outline-none data-open:pop-in",
            className,
          )}
          {...props}
        >
          <BaseCombobox.Input
            aria-label={search}
            placeholder={search}
            {...(onKeyDown && { onKeyDown })}
            className={
              isShort
                ? "sr-only"
                : "h-11 shrink-0 border-b border-hair bg-transparent px-3 text-base outline-none placeholder:text-text-2 sm:h-(--ctl) sm:text-[length:inherit]"
            }
          />
          <BaseCombobox.Empty className="p-3 text-text-2 empty:hidden">{empty}</BaseCombobox.Empty>
          <BaseCombobox.List className="min-h-0 scroll-py-1 overflow-y-auto overscroll-contain p-1 data-empty:hidden">
            {(item: Item) => (
              <BaseCombobox.Item
                key={item.value}
                value={item}
                className="flex min-h-(--row-h) cursor-pointer items-center gap-2 rounded-lg px-2 outline-none select-none data-highlighted:bg-(--wash-on) max-sm:min-h-11"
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
            <p role="status" className="border-t border-hair px-3 py-2 text-pretty text-text-2">
              {status}
            </p>
          )}
          {footer && <div className="border-t border-hair p-1">{footer}</div>}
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
  className,
  ...trigger
}: {
  items: Item[];
  value: string;
  choose: (value: string) => void;
  /** What the search in the list is for. */
  search: string;
  readOnly: boolean;
  className?: string;
  "aria-labelledby": string;
  "aria-busy": boolean;
}) {
  const chosen = items.find((item) => item.value === value) ?? { value, label: value };
  return (
    <ComboboxRoot
      items={items}
      value={chosen}
      isItemEqualToValue={(a, b) => a.value === b.value}
      readOnly={readOnly}
      autoHighlight
      onValueChange={(next) => {
        if (next && next.value !== value) choose(next.value);
      }}
    >
      <ComboboxTrigger
        data-slot="combobox-trigger"
        className={cn(
          "flex h-(--ctl-sm) min-w-28 cursor-pointer items-center justify-between gap-1.5 rounded-lg border border-hair-2 bg-card pr-2 pl-2.5 text-left whitespace-nowrap shadow-(--sh-card) select-none hover:bg-(--card-hover) aria-busy:cursor-wait max-sm:h-11",
          className,
        )}
        {...trigger}
      >
        <span className="min-w-0 truncate">
          <BaseCombobox.Value />
        </span>
        <BaseCombobox.Icon render={<ChevronDown className="size-3.5 shrink-0 text-icon" />} />
      </ComboboxTrigger>
      <ComboboxList align="end" search={search} aria-labelledby={trigger["aria-labelledby"]} />
    </ComboboxRoot>
  );
}
