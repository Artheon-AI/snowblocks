import { Combobox as BaseCombobox } from "@base-ui/react/combobox";
import { Check, ChevronDown } from "lucide-react";

import { cn } from "@/lib/utils";

type Item = { value: string; label: string };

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
    <BaseCombobox.Root
      items={items}
      value={chosen}
      isItemEqualToValue={(a, b) => a.value === b.value}
      readOnly={readOnly}
      autoHighlight
      onValueChange={(next) => {
        if (next && next.value !== value) choose(next.value);
      }}
    >
      <BaseCombobox.Trigger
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
      </BaseCombobox.Trigger>
      <BaseCombobox.Portal>
        <BaseCombobox.Positioner align="end" sideOffset={4} collisionPadding={8}>
          <BaseCombobox.Popup
            aria-labelledby={trigger["aria-labelledby"]}
            className="surface-pop flex max-h-[min(22rem,var(--available-height))] w-[max(18rem,var(--anchor-width))] max-w-(--available-width) flex-col rounded-xl outline-none data-open:pop-in"
          >
            <BaseCombobox.Input
              aria-label={search}
              placeholder={search}
              className="h-11 shrink-0 border-b border-hair bg-transparent px-3 text-base outline-none placeholder:text-text-2 sm:h-(--ctl) sm:text-[length:inherit]"
            />
            <BaseCombobox.Empty className="p-3 text-text-2 empty:hidden">
              No matches
            </BaseCombobox.Empty>
            <BaseCombobox.List className="min-h-0 scroll-py-1 overflow-y-auto overscroll-contain p-1 data-empty:hidden">
              {(item: Item) => (
                <BaseCombobox.Item
                  key={item.value}
                  value={item}
                  className="flex min-h-(--row-h) cursor-pointer items-center justify-between gap-4 rounded-lg px-2 outline-none select-none data-highlighted:bg-(--wash-on) max-sm:min-h-11"
                >
                  {item.label}
                  <BaseCombobox.ItemIndicator
                    render={<Check aria-hidden className="size-4 shrink-0" />}
                  />
                </BaseCombobox.Item>
              )}
            </BaseCombobox.List>
          </BaseCombobox.Popup>
        </BaseCombobox.Positioner>
      </BaseCombobox.Portal>
    </BaseCombobox.Root>
  );
}
