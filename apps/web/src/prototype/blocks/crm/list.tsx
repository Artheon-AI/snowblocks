// PROTOTYPE ONLY. The page of one list: some companies, contacts or deals that go through stages
// of the list's own.
import { ClipboardPaste, List, MoreHorizontal, PencilLine, Plus, Trash2 } from "lucide-react";
import { useState } from "react";

import { go } from "../../nav";
import { Question } from "../../shared/form-window";
import { Button } from "../../ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../../ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "../../ui/popover";
import { openWindow, told } from "./actions";
import { Nothing } from "./empty";
import {
  addToList,
  blank,
  deleteList,
  KIND_NAME,
  recordIn,
  removeFromList,
  useCrm,
  type CrmList,
} from "./model";
import { PageMore } from "./page-more";
import { PickRecord } from "./pickers";
import { RecordsPage } from "./records-page";

function AddTo({
  list,
  open,
  setOpen,
}: {
  list: CrmList;
  /** Kept by the page: after the first one the button stands elsewhere, and picking goes on. */
  open: boolean;
  setOpen: (open: boolean) => void;
}) {
  const data = useCrm();
  const has = list.entries.map((entry) => entry.ref);
  const { many } = KIND_NAME[list.of];
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            data-changes
            size="sm"
            aria-label={`Add ${many}`}
            className="ml-1 @max-lg:w-(--ctl-sm) @max-lg:px-0 @max-lg:has-data-[icon=inline-start]:pl-0"
          />
        }
      >
        <Plus data-icon="inline-start" />
        <span className="@max-lg:hidden">Add {many}</span>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72 gap-0 p-1">
        <PickRecord
          kind={list.of}
          many
          value={has}
          onPick={(refs) => {
            const added = refs.filter((ref) => !has.includes(ref));
            const gone = has.filter((ref) => !refs.includes(ref));
            if (added.length > 0) addToList(list.id, added);
            if (gone.length > 0)
              told(
                `${recordIn(data, gone[0])?.name ?? ""} removed from ${list.name}`,
                removeFromList(list.id, gone),
                "Still in the CRM.",
              );
          }}
        />
        <div className="mt-1 border-t border-hair pt-1">
          <Button
            variant="ghost"
            size="sm"
            className="w-full justify-start font-normal"
            onClick={() => openWindow("paste", { kind: list.of, list: list.id })}
          >
            <ClipboardPaste data-icon="inline-start" />
            Paste several
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

/** Says what goes with a list, and what does not. */
function DeleteList({ list, close }: { list: CrmList; close: () => void }) {
  const { one, many } = KIND_NAME[list.of];
  const count = list.entries.length;
  const filled = list.fields.filter((field) =>
    list.entries.some((entry) => !blank(entry.values[field.id])),
  );
  return (
    <Question
      destructive
      title={`Delete the list ${list.name}?`}
      text={
        count === 0
          ? "Nothing is in it."
          : `Its stages${filled.length > 0 ? ` and ${filled.map((field) => `“${field.name}”`).join(", ")}` : ""} are lost. The ${String(count)} ${count === 1 ? one : many} stay in the CRM.`
      }
      action="Delete list"
      close={close}
      onConfirm={() => {
        close();
        const commit = deleteList(list.id);
        go(`b/crm/${KIND_NAME[list.of].page}`);
        told(`${list.name} is deleted`, commit);
      }}
    />
  );
}

export function ListPage({ id }: { id: string }) {
  const data = useCrm();
  const [asking, setAsking] = useState(false);
  const [adding, setAdding] = useState(false);
  const list = data.lists[id];
  if (!list)
    return (
      <Nothing icon={<List />} title="This list is gone" text="Somebody deleted it.">
        <Button variant="outline" onClick={() => go("b/crm/companies")}>
          Go to Companies
        </Button>
      </Nothing>
    );
  const { many } = KIND_NAME[list.of];
  const menu = (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<Button variant="ghost" size="icon-sm" aria-label="More for this list" />}
      >
        <MoreHorizontal />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48">
        <DropdownMenuGroup>
          <DropdownMenuItem data-changes onClick={() => openWindow("edit-list", { list: id })}>
            <PencilLine /> Name and stages
          </DropdownMenuItem>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <PageMore page={`list-${id}`} />
        <DropdownMenuSeparator />
        <DropdownMenuItem data-changes variant="destructive" onClick={() => setAsking(true)}>
          <Trash2 /> Delete the list
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
  return (
    <>
      <RecordsPage
        key={id}
        page={`list-${id}`}
        actions={
          <>
            {menu}
            <AddTo list={list} open={adding} setOpen={setAdding} />
          </>
        }
        empty={
          <Nothing
            icon={<List />}
            title={`${list.name} is empty`}
            text={`Pick ${many} for it. They stay in ${many.charAt(0).toUpperCase()}${many.slice(1)} too.`}
          >
            <AddTo list={list} open={adding} setOpen={setAdding} />
            {menu}
          </Nothing>
        }
      />
      {asking && <DeleteList list={list} close={() => setAsking(false)} />}
    </>
  );
}
