import { Columns3 } from "lucide-react";
import { useRef } from "react";

import { Button, buttonVariants } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { PickMany } from "@/features/records/picker";
import { useSource } from "@/features/records/source";
import type { TableLayout } from "@/features/records/table/layout";
import type { RecordKind } from "@/lib/place";
import { useFields } from "@/sync/records/use-records";
import { isOwn } from "@/features/native-blocks/crm/own-values";
import { choosing, offeredOn, usual } from "./card-shows";

/**
 * Chooses what the cards of a board show. The names, and what is wrong with one, always stand
 * there.
 */
export function CardFields({
  kind,
  card,
  arrange,
}: {
  kind: RecordKind;
  /** Missing until somebody chose something. */
  card: string[] | undefined;
  arrange: (change: TableLayout) => void;
}) {
  const { records } = useSource();
  useFields(records, kind);
  const content = useRef<HTMLDivElement>(null);
  const all = offeredOn(records, kind);
  const options = all.map((name) => ({
    ...{ id: name, name: records.column({ kind, column: name })!.label },
    ...{ colour: "", means: null },
  }));
  const label = "What a card shows";
  return (
    <Popover>
      <PopoverTrigger
        aria-label={label}
        title={label}
        className={buttonVariants({ variant: "tool", size: "icon-sm" })}
      >
        <Columns3 aria-hidden />
      </PopoverTrigger>
      <PopoverContent ref={content} align="end" aria-label={label} className="w-60">
        <PickMany
          is={{ type: "choice", options }}
          label={label}
          search="Show on a card"
          value={all.filter((name) => (card ?? usual).includes(name))}
          most={Infinity}
          // In the order of the fields, so that every card reads the same.
          pick={(chosen) => {
            // A field that is deleted now can come back, and then it is on the cards again.
            const away = (card ?? []).filter((name) => isOwn(name) && !all.includes(name));
            arrange(choosing([...all.filter((name) => chosen.includes(name)), ...away]));
          }}
        />
        {card && (
          <Button
            variant="tool"
            size="sm"
            className="mt-1 w-full justify-start px-2 font-normal"
            onClick={() => {
              // The button goes, and the list goes on with the keyboard.
              content.current?.querySelector("input")?.focus();
              arrange(choosing(undefined));
            }}
          >
            Reset the fields
          </Button>
        )}
      </PopoverContent>
    </Popover>
  );
}
