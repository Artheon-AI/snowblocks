import { Menu } from "@base-ui/react/menu";
import { MoreHorizontal } from "lucide-react";
import { useRef, useState } from "react";

import { MenuItem, menuSurface } from "@/components/menu";
import { Button, buttonVariants } from "@/components/ui/button";
import { typeNameOf } from "@/features/records/fields/type-name";
import { KeptOptions } from "@/features/records/options/kept-options";
import type { ListWords } from "@/features/records/options/words";
import { useSource } from "@/features/records/source";
import { FieldIcon } from "@/features/records/table/field-list";
import type { RecordKind } from "@/lib/place";
import { cn } from "@/lib/utils";
import { present } from "@/sync/records/columns";
import type { Column } from "@/sync/records/types";
import { useFields } from "@/sync/records/use-records";
import { choiceIn } from "@/sync/records/uses";
import { lists } from "./why";

type Edits = {
  words: ListWords;
  /** What the menu calls it. */
  name: string;
  /** What one of them is called where it stands alone. */
  one: string;
};
/** The lists that are changed at the line of their field. Every other one has a page of its own. */
const edits: Record<string, Edits> = {
  industry: { words: lists.industry, name: "Edit options", one: "Industry" },
  source: { words: lists.source, name: "Edit options", one: "Source" },
  type: { words: lists.type, name: "Edit options", one: "Type" },
  // What a contact is to the deal stands in the link that leads there.
  "deal contacts": { words: lists.role, name: "Edit roles", one: "Role" },
};

/** A field that is always there, and the options that the team can change of it. */
export function BuiltIn({
  kind,
  name,
  column,
  locked,
}: {
  kind: RecordKind;
  /** The cell that shows it. */
  name: string;
  column: Column;
  locked: boolean;
}) {
  const { records } = useSource();
  const { fields } = useFields(records, kind);
  const [isOpen, setOpen] = useState(false);
  const more = useRef<HTMLButtonElement>(null);
  /** The editor has the keyboard then. */
  const hasChosen = useRef(false);
  const label = name === "name" ? "Name" : column.label;
  const edit = edits[`${kind} ${name}`] ?? edits[name];
  const { list } = edit?.words ?? {};
  const choice = edit && choiceIn(fields, { field: list === "role" ? "contacts.role" : name });
  const close = () => {
    setOpen(false);
    more.current?.focus();
  };
  return (
    <>
      <li className="flex min-h-(--line-h) items-center gap-(--space-2-5)">
        <FieldIcon is={column.is} of={column.of} />
        <span className="min-w-0 flex-1 truncate">{label}</span>
        <span className="shrink-0 text-text-2">{typeNameOf(column)}</span>
        {!locked && choice && (
          <Menu.Root onOpenChange={(open) => open && (hasChosen.current = false)}>
            <Menu.Trigger
              ref={more}
              aria-label={`More for ${label}`}
              className={cn(buttonVariants({ variant: "ghost", size: "icon-sm" }), "shrink-0")}
            >
              <MoreHorizontal aria-hidden />
            </Menu.Trigger>
            <Menu.Portal>
              <Menu.Positioner align="end" sideOffset={4} collisionPadding={8} className="z-50">
                <Menu.Popup
                  className={cn(menuSurface, "w-40 outline-none")}
                  finalFocus={() => !hasChosen.current}
                >
                  <MenuItem
                    onClick={() => {
                      hasChosen.current = true;
                      setOpen(true);
                    }}
                  >
                    {edit.name}
                  </MenuItem>
                </Menu.Popup>
              </Menu.Positioner>
            </Menu.Portal>
          </Menu.Root>
        )}
      </li>
      {isOpen && !locked && choice && (
        <li className="py-(--space-3)">
          <div className="surface-card flex max-w-md flex-col gap-(--space-3) rounded-xl px-(--space-4) py-(--space-3) shadow-none">
            <KeptOptions
              words={edit.words}
              locked={false}
              label={`Options of ${label}`}
              one={edit.one}
              addLabel={`Add ${/^[AEIOU]/.test(edit.one) ? "an" : "a"} ${edit.words.one}`}
              options={present(choice.options)}
              start={present(choice.options)[0]?.id}
            />
            <Button variant="outline" size="sm" className="self-end max-sm:h-11" onClick={close}>
              Done
            </Button>
          </div>
        </li>
      )}
    </>
  );
}
