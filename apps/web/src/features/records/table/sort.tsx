import { Menu } from "@base-ui/react/menu";
import { Check } from "lucide-react";
import type { ReactNode } from "react";

import { MenuItem, menuSurface } from "@/components/menu";
import { buttonVariants } from "@/components/ui/button";
import { useSource } from "@/features/records/source";
import { cn } from "@/lib/utils";
import { sortWords, type Shown, type TableLayout } from "./layout";

/** The order of a list on a phone, where no column has a heading. */
export function SortButton({
  kind,
  columns,
  sort,
  arrange,
  icon,
}: {
  kind: string;
  columns: Shown[];
  sort: TableLayout["sort"];
  arrange: (change: TableLayout) => void;
  icon: ReactNode;
}) {
  const { records } = useSource();
  return (
    <Menu.Root>
      <Menu.Trigger
        aria-label="Sort"
        className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "size-11 px-0")}
      >
        {icon}
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner align="start" sideOffset={4} collisionPadding={8} className="z-50">
          <Menu.Popup className={cn(menuSurface, "w-72")}>
            {columns.flatMap(({ name }) => {
              const { label, by, is } = records.column({ kind, column: name })!;
              return [false, true].map((descending) => {
                const isNow = (sort?.field ?? "name") === by && !!sort?.descending === descending;
                return (
                  <MenuItem
                    key={`${name} ${String(descending)}`}
                    aria-current={isNow || undefined}
                    onClick={() =>
                      arrange({
                        sort: by === "name" && !descending ? undefined : { field: by, descending },
                      })
                    }
                  >
                    <span className="min-w-0 flex-1 truncate">
                      {label}{" "}
                      <span className="text-text-2">{sortWords(is)[descending ? 1 : 0]}</span>
                    </span>
                    {isNow && <Check aria-hidden />}
                  </MenuItem>
                );
              });
            })}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}
