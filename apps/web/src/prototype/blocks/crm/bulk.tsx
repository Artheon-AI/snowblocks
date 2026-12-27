// PROTOTYPE ONLY. The bar over the foot of a table once rows are ticked.
import {
  Download,
  GitMerge,
  ListPlus,
  ListX,
  PencilLine,
  Trash2,
  UserRound,
  X,
} from "lucide-react";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";

import { Button } from "../../ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "../../ui/popover";
import { deleteAll, moveDeals, openWindow, told } from "./actions";
import { valueOf, type Row } from "./derive";
import {
  addToList,
  KIND_NAME,
  removeFromList,
  setFieldOfMany,
  setListValue,
  type Column,
  type Data,
  type Kind,
  type Value,
} from "./model";
import { memberChoices, optionChoices, Pick, PickDay, PickRecord, type Choice } from "./pickers";
import { fieldAt, fieldsOf } from "./schema";
import { exportOf } from "./values";
import { Input } from "../../ui/input";
import { readValue } from "./values";

const count = (kind: Kind, many: number) =>
  `${String(many)} ${many === 1 ? KIND_NAME[kind].one : KIND_NAME[kind].many}`;

function Tool({
  icon,
  label,
  children,
}: {
  icon: ReactNode;
  label: string;
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={<Button variant="ghost" size="sm" aria-label={label} className="font-normal" />}
      >
        {icon}
        <span className="@max-3xl:hidden">{label}</span>
      </PopoverTrigger>
      <PopoverContent side="top" align="start" className="w-60 p-1">
        {children(() => setOpen(false))}
      </PopoverContent>
    </Popover>
  );
}

/** One field first, then its new value for every ticked record. */
function EditField({
  data,
  kind,
  refs,
  listId,
  close,
}: {
  data: Data;
  kind: Kind;
  refs: string[];
  listId?: string | undefined;
  close: () => void;
}) {
  const [path, setPath] = useState<string | null>(null);
  const [text, setText] = useState("");
  const list = listId ? data.lists[listId] : undefined;
  const paths = [
    ...(list ? ["list.stage", ...list.fields.map((entry) => `list.${entry.id}`)] : []),
    ...fieldsOf(data, kind)
      .filter((entry) => !entry.computed && entry.id !== "name")
      .map((entry) => entry.id),
  ];
  const field = path ? fieldAt(data, kind, path, listId) : undefined;
  const save = (value: Value) => {
    if (!path || !field || value === undefined) return;
    close();
    if (path === "stage") return moveDeals(refs, String(value));
    const commit =
      path.startsWith("list.") && list
        ? setListValue(list.id, refs, path.slice(5), value)
        : setFieldOfMany(refs, path, value);
    told(`${field.name} changed for ${count(kind, refs.length)}`, commit);
  };
  if (!field)
    return (
      <Pick
        search
        placeholder="Which field"
        choices={paths.flatMap((id): Choice[] => {
          const found = fieldAt(data, kind, id, listId);
          return found ? [{ id, name: found.name }] : [];
        })}
        value={[]}
        onPick={([id]) => id && setPath(id)}
      />
    );
  if (field.type === "date")
    return (
      <div className="p-1.5">
        <PickDay value={undefined} onPick={save} />
      </div>
    );
  if (field.type === "user" || field.type === "select" || field.type === "status")
    return (
      <Pick
        choices={field.type === "user" ? memberChoices() : optionChoices(field.options)}
        value={[]}
        onPick={([id]) => save(id ?? null)}
      />
    );
  if (field.type === "record" || field.type === "records")
    return (
      <PickRecord
        kind={field.to ?? "company"}
        value={[]}
        onPick={(picked) => save(field.type === "records" ? picked : (picked[0] ?? null))}
      />
    );
  return (
    <form
      className="flex gap-2 p-1.5"
      onSubmit={(event) => {
        event.preventDefault();
        save(readValue(field, text));
      }}
    >
      <Input
        autoFocus
        aria-label={field.name}
        placeholder={field.name}
        value={text}
        onChange={(event) => setText(event.target.value)}
      />
      <Button type="submit">Change</Button>
    </form>
  );
}

/** A CSV of what the table shows. */
export function exportRows(
  data: Data,
  rows: Row[],
  columns: Column[],
  kind: Kind,
  name: string,
): void {
  const fields = columns.flatMap(({ field: path }) => {
    const field = fieldAt(data, kind, path, rows[0]?.list?.id);
    return field ? [{ path, field }] : [];
  });
  const quote = (text: string) => (/[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text);
  const lines = [
    fields.map(({ field }) => quote(field.name)).join(","),
    ...rows.map((row) =>
      fields
        .map(({ path, field }) => quote(exportOf(data, field, valueOf(data, row, path))))
        .join(","),
    ),
  ];
  const url = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/csv" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `${name}.csv`;
  link.click();
  URL.revokeObjectURL(url);
  toast(`${count(kind, rows.length)} exported`, { description: `${name}.csv` });
}

export function BulkBar({
  data,
  kind,
  rows,
  columns,
  listId,
  name,
  clear,
}: {
  data: Data;
  kind: Kind;
  /** The ticked ones. */
  rows: Row[];
  columns: Column[];
  listId?: string | undefined;
  name: string;
  clear: () => void;
}) {
  if (rows.length === 0) return null;
  const refs = rows.map((row) => row.rec.ref);
  const lists = Object.values(data.lists).filter((list) => list.of === kind && list.id !== listId);
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-(--th-h) z-30 flex justify-center px-3 pb-3">
      <div
        role="toolbar"
        aria-label="Ticked rows"
        className="surface-pop pop-in pointer-events-auto flex max-w-full items-center gap-0.5 rounded-xl p-1"
      >
        <span className="px-2 font-medium whitespace-nowrap tabular-nums">
          {rows.length} ticked
        </span>
        <span aria-hidden className="mx-1 h-4 w-px bg-hair-2" />
        <Tool icon={<PencilLine />} label="Edit a field">
          {(close) => (
            <EditField data={data} kind={kind} refs={refs} listId={listId} close={close} />
          )}
        </Tool>
        <Tool icon={<UserRound />} label="Assign">
          {(close) => (
            <Pick
              choices={memberChoices()}
              value={[]}
              onPick={([id]) => {
                close();
                if (id)
                  told(`${count(kind, refs.length)} assigned`, setFieldOfMany(refs, "owner", id));
              }}
            />
          )}
        </Tool>
        <Tool icon={<ListPlus />} label="Add to a list">
          {(close) =>
            lists.length > 0 ? (
              <Pick
                choices={lists.map((list) => ({ id: list.id, name: list.name }))}
                value={[]}
                onPick={([id]) => {
                  close();
                  if (id) told(`Added to ${data.lists[id]?.name ?? ""}`, addToList(id, refs));
                }}
              />
            ) : (
              <Button
                variant="ghost"
                className="justify-start font-normal"
                onClick={() => {
                  close();
                  openWindow("new-list", { kind, refs });
                }}
              >
                New list of these
              </Button>
            )
          }
        </Tool>
        {refs.length === 2 && kind !== "deal" && (
          <Button
            variant="ghost"
            size="sm"
            className="font-normal"
            aria-label="Merge"
            onClick={() => openWindow("merge", { refs })}
          >
            <GitMerge />
            <span className="@max-3xl:hidden">Merge</span>
          </Button>
        )}
        <Button
          variant="ghost"
          size="sm"
          className="font-normal"
          aria-label="Export"
          onClick={() => exportRows(data, rows, columns, kind, name)}
        >
          <Download />
          <span className="@max-3xl:hidden">Export</span>
        </Button>
        {listId ? (
          <Button
            variant="ghost"
            size="sm"
            className="font-normal"
            aria-label="Remove from this list"
            onClick={() => {
              clear();
              told(
                `Removed from ${data.lists[listId]?.name ?? "the list"}`,
                removeFromList(listId, refs),
              );
            }}
          >
            <ListX />
            <span className="@max-3xl:hidden">Remove from list</span>
          </Button>
        ) : (
          <Button
            variant="ghost"
            size="sm"
            className="font-normal"
            aria-label="Delete"
            onClick={() => {
              clear();
              deleteAll(refs);
            }}
          >
            <Trash2 />
            <span className="@max-3xl:hidden">Delete</span>
          </Button>
        )}
        <span aria-hidden className="mx-1 h-4 w-px bg-hair-2" />
        <Button variant="ghost" size="icon-sm" aria-label="Untick all" onClick={clear}>
          <X />
        </Button>
      </div>
    </div>
  );
}
