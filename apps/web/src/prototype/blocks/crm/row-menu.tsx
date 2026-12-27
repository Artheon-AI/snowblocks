// PROTOTYPE ONLY. What a right press on a row offers, for that row or for all that are ticked.
import { Copy, ExternalLink, GitMerge, ListPlus, ListX, PanelRight, Trash2 } from "lucide-react";

import { openRecord } from "../../nav";
import {
  ContextMenuGroup,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
} from "../../ui/context-menu";
import { deleteAll, openWindow, told } from "./actions";
import type { Row } from "./derive";
import { addToList, KIND_NAME, removeFromList, type Data, type Kind } from "./model";

export function RowMenu({
  data,
  kind,
  rows,
  listId,
  clear,
}: {
  data: Data;
  kind: Kind;
  rows: Row[];
  listId?: string | undefined;
  clear: () => void;
}) {
  const refs = rows.map((row) => row.rec.ref);
  const [first] = rows;
  if (!first) return null;
  const list = listId ? data.lists[listId] : undefined;
  const lists = Object.values(data.lists).filter((one) => one.of === kind && one.id !== listId);
  const single = rows.length === 1;
  const what = single ? "" : ` ${String(rows.length)} ${KIND_NAME[kind].many}`;
  return (
    <>
      {single && (
        <>
          <ContextMenuGroup>
            <ContextMenuItem onClick={() => openRecord(first.rec.ref, { force: "page" })}>
              <ExternalLink /> Open
            </ContextMenuItem>
            <ContextMenuItem onClick={() => openRecord(first.rec.ref, { force: "peek" })}>
              <PanelRight /> Open beside
            </ContextMenuItem>
            <ContextMenuItem
              onClick={() =>
                void navigator.clipboard?.writeText(first.rec.name).catch(() => undefined)
              }
            >
              <Copy /> Copy name
            </ContextMenuItem>
          </ContextMenuGroup>
          <ContextMenuSeparator />
        </>
      )}
      <ContextMenuGroup>
        <ContextMenuSub>
          <ContextMenuSubTrigger data-changes>
            <ListPlus /> Add{what} to a list
          </ContextMenuSubTrigger>
          <ContextMenuSubContent className="w-56">
            {lists.map((one) => (
              <ContextMenuItem
                key={one.id}
                onClick={() => {
                  clear();
                  told(`Added to ${one.name}`, addToList(one.id, refs));
                }}
              >
                <span className="truncate">{one.name}</span>
              </ContextMenuItem>
            ))}
            {lists.length > 0 && <ContextMenuSeparator />}
            <ContextMenuItem onClick={() => openWindow("new-list", { kind, refs })}>
              New list
            </ContextMenuItem>
          </ContextMenuSubContent>
        </ContextMenuSub>
        {rows.length < 3 && kind !== "deal" && (
          <ContextMenuItem data-changes onClick={() => openWindow("merge", { refs })}>
            <GitMerge /> {single ? "Merge with another" : "Merge the two"}
          </ContextMenuItem>
        )}
      </ContextMenuGroup>
      <ContextMenuSeparator />
      <ContextMenuGroup>
        {list && (
          <ContextMenuItem
            data-changes
            onClick={() => {
              clear();
              told(
                `${single ? first.rec.name : `${String(rows.length)} ${KIND_NAME[kind].many}`} removed from ${list.name}`,
                removeFromList(list.id, refs),
                "Still in the CRM.",
              );
            }}
          >
            <ListX /> Remove from {list.name}
          </ContextMenuItem>
        )}
        <ContextMenuItem
          data-changes
          variant="destructive"
          onClick={() => {
            clear();
            deleteAll(refs);
          }}
        >
          <Trash2 /> Delete{what || (list ? ` the ${KIND_NAME[kind].one}` : "")}
        </ContextMenuItem>
      </ContextMenuGroup>
    </>
  );
}
