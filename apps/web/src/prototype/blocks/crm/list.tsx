// PROTOTYPE ONLY. The page of one list: some companies, contacts or deals that go through stages
// of the list's own.
import { List, MoreHorizontal, Plus } from "lucide-react";

import { go } from "../../nav";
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
import { valueOf, type Row } from "./derive";
import { Nothing } from "./empty";
import { Show } from "./fields";
import { RecordMark } from "./marks";
import { addToList, deleteList, KIND_NAME, removeFromList, useCrm, type CrmList } from "./model";
import { PickRecord } from "./pickers";
import { RecordsPage } from "./records-page";
import { fieldAt } from "./schema";

function ListCard({ row }: { row: Row }) {
  const data = useCrm();
  const { rec, list } = row;
  const company = rec.kind === "person" ? fieldAt(data, "person", "company") : undefined;
  const shown = (list?.fields ?? []).flatMap((entry) => {
    const path = `list.${entry.id}`;
    const field = fieldAt(data, rec.kind, path, list?.id);
    const value = valueOf(data, row, path);
    return field && value ? [{ path, field, name: entry.name }] : [];
  });
  return (
    <>
      <div className="flex items-center gap-2">
        <RecordMark rec={rec} />
        <span className="min-w-0 flex-1 truncate font-medium">{rec.name}</span>
      </div>
      {company && valueOf(data, row, "company") ? (
        <span className="flex min-w-0 text-text-2">
          <Show data={data} row={row} path="company" field={company} />
        </span>
      ) : null}
      {shown.length > 0 && (
        <dl className="flex flex-col gap-1">
          {shown.map(({ path, field, name }) => (
            <div key={path} className="flex min-w-0 gap-2">
              <dt className="shrink-0 text-text-2">{name}</dt>
              <dd className="flex min-w-0 items-center">
                <Show data={data} row={row} path={path} field={field} />
              </dd>
            </div>
          ))}
        </dl>
      )}
    </>
  );
}

function AddTo({ list }: { list: CrmList }) {
  const has = list.entries.map((entry) => entry.ref);
  return (
    <Popover>
      <PopoverTrigger
        render={<Button size="sm" aria-label={`Add ${KIND_NAME[list.of].many}`} className="ml-1" />}
      >
        <Plus data-icon="inline-start" />
        <span className="@max-lg:hidden">Add {KIND_NAME[list.of].many}</span>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72 p-1">
        <PickRecord
          kind={list.of}
          many
          value={has}
          onPick={(refs) => {
            const added = refs.filter((ref) => !has.includes(ref));
            const gone = has.filter((ref) => !refs.includes(ref));
            if (added.length > 0) addToList(list.id, added);
            if (gone.length > 0) removeFromList(list.id, gone);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}

export function ListPage({ id }: { id: string }) {
  const data = useCrm();
  const list = data.lists[id];
  if (!list)
    return (
      <Nothing icon={<List />} title="This list is gone" text="Somebody deleted it.">
        <Button variant="outline" onClick={() => go("b/crm/companies")}>
          Go to Companies
        </Button>
      </Nothing>
    );
  return (
    <RecordsPage
      key={id}
      page={`list-${id}`}
      card={(row) => <ListCard row={row} />}
      actions={
        <>
          <DropdownMenu>
            <DropdownMenuTrigger
              render={<Button variant="ghost" size="icon-sm" aria-label="More for this list" />}
            >
              <MoreHorizontal />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-44">
              <DropdownMenuGroup>
                <DropdownMenuItem onClick={() => openWindow("edit-list", { list: id })}>
                  Name and stages
                </DropdownMenuItem>
              </DropdownMenuGroup>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                variant="destructive"
                onClick={() => {
                  const commit = deleteList(id);
                  go("b/crm/companies");
                  told(`${list.name} is deleted`, commit, "Its records stay in the CRM.");
                }}
              >
                Delete the list
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <AddTo list={list} />
        </>
      }
      empty={
        <Nothing
          icon={<List />}
          title={`Nobody is in ${list.name} yet`}
          text="Add records here, or tick rows in a table and choose Add to a list."
        >
          <AddTo list={list} />
        </Nothing>
      }
    />
  );
}
