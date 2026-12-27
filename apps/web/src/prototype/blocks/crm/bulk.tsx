// PROTOTYPE ONLY. The bar over the foot of a table once rows are ticked. Everything on it says for
// how many records it is, and every change is one, so one undo.
import {
  Download,
  GitMerge,
  ListPlus,
  ListX,
  PencilLine,
  Plus,
  Trash2,
  UserRound,
  X,
} from "lucide-react";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";

import { looksOnly } from "../../nav";
import { Button } from "../../ui/button";
import { Input } from "../../ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "../../ui/popover";
import { deleteAll, moveDeals, openWindow, told } from "./actions";
import { changeOf, writable } from "./cells";
import { valueOf, type Row } from "./derive";
import { FieldList, pathsOf } from "./field-list";
import { Stars } from "./fields";
import {
  addToList,
  KIND_NAME,
  removeFromList,
  setCells,
  type Column,
  type Data,
  type Field,
  type Kind,
  type Money,
  type Value,
} from "./model";
import { inOrder, manyOf } from "./many";
import { memberChoices, optionChoices, Pick, PickDay, PickMoney, PickRecord } from "./pickers";
import { currencyIn, fieldAt, NO_MONEY } from "./schema";
import { exportOf, readValue } from "./values";

const count = (kind: Kind, many: number) =>
  `${many.toLocaleString("en-GB")} ${many === 1 ? KIND_NAME[kind].one : KIND_NAME[kind].many}`;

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
        render={
          <Button
            data-changes
            variant="ghost"
            size="sm"
            aria-label={label}
            title={label}
            className="font-normal max-sm:size-10"
          />
        }
      >
        {icon}
        <span className="@max-3xl:hidden">{label}</span>
      </PopoverTrigger>
      <PopoverContent side="top" align="start" className="w-64 p-1">
        {children(() => setOpen(false))}
      </PopoverContent>
    </Popover>
  );
}

/** Asks for one value of a field, the same way a cell does. */
function NewValue({ field, save }: { field: Field; save: (value: Value) => void }) {
  const [text, setText] = useState("");
  const [wrong, setWrong] = useState(false);
  const [many, setMany] = useState<string[]>([]);
  const [money, setMoney] = useState<Money>(NO_MONEY);
  const done = (
    <div className="flex justify-end p-1.5">
      <Button size="sm" onClick={() => save(many)}>
        Change
      </Button>
    </div>
  );
  switch (field.type) {
    case "date":
      return (
        <div className="p-1.5">
          <PickDay value={undefined} onPick={save} />
        </div>
      );
    case "user":
    case "select":
    case "status":
      return (
        <Pick
          choices={field.type === "user" ? memberChoices() : optionChoices(field.options)}
          value={[]}
          clear={
            field.type === "status" ? undefined : field.type === "user" ? "Nobody" : "Leave empty"
          }
          onPick={([id]) => save(id ?? null)}
        />
      );
    case "check":
      return (
        <Pick
          choices={[
            { id: "yes", name: "Yes" },
            { id: "no", name: "No" },
          ]}
          value={[]}
          onPick={([id]) => save(id === "yes")}
        />
      );
    case "rating":
      return (
        <Pick
          choices={[1, 2, 3, 4, 5].map((stars) => ({
            id: String(stars),
            name: "",
            mark: <Stars value={stars} />,
          }))}
          value={[]}
          clear="Leave empty"
          onPick={([id]) => save(Number(id) || null)}
        />
      );
    case "multi":
      return (
        <>
          <Pick many choices={optionChoices(field.options)} value={many} onPick={setMany} />
          {done}
        </>
      );
    case "record":
      return (
        <PickRecord
          kind={field.to ?? "company"}
          value={[]}
          onPick={(refs) => save(refs[0] ?? null)}
        />
      );
    case "records":
      return (
        <>
          <PickRecord many kind={field.to ?? "person"} value={many} onPick={setMany} />
          {done}
        </>
      );
    case "value":
      return (
        <div className="p-1.5">
          <PickMoney value={money} onChange={setMoney} onDone={() => save(money)} />
        </div>
      );
    default:
      return (
        <form
          className="flex gap-2 p-1.5"
          onSubmit={(event) => {
            event.preventDefault();
            const value = readValue(field, text);
            if (value === undefined) setWrong(true);
            else save(value);
          }}
        >
          <Input
            autoFocus
            aria-label={field.name}
            aria-invalid={wrong || undefined}
            placeholder={field.name}
            value={text}
            onChange={(event) => {
              setText(event.target.value);
              setWrong(false);
            }}
          />
          <Button type="submit">{text.trim() ? "Change" : "Empty"}</Button>
        </form>
      );
  }
}

/** One field first, then its new value for every ticked record. */
function EditField({
  data,
  kind,
  rows,
  listId,
  close,
}: {
  data: Data;
  kind: Kind;
  rows: Row[];
  listId?: string | undefined;
  close: () => void;
}) {
  const [path, setPath] = useState<string | null>(null);
  const field = path ? fieldAt(data, kind, path, listId) : undefined;
  if (!path || !field)
    return (
      <FieldList
        data={data}
        kind={kind}
        listId={listId}
        placeholder="Which field"
        hide={pathsOf(data, kind, listId)
          .filter(
            ({ path: one, field: known }) =>
              known.computed || one === "name" || (one.includes(".") && !one.startsWith("list.")),
          )
          .map((one) => one.path)}
        onPick={setPath}
      />
    );
  const save = (value: Value) => {
    if (value === undefined) return;
    close();
    if (path === "stage")
      return moveDeals(
        rows.map((row) => row.rec.ref),
        String(value),
      );
    const can = rows.filter((row) => writable(data, row, path, field));
    const left = rows.length - can.length;
    const commit = setCells(
      `Changed ${field.name.toLowerCase()} of ${count(kind, can.length)}`,
      can.map((row) => changeOf(data, row, path, value)),
    );
    told(
      `${field.name} changed for ${count(kind, can.length)}`,
      commit,
      left > 0
        ? `${count(kind, left)} have the ${field.name.toLowerCase()} of the company`
        : undefined,
    );
  };
  return (
    <>
      <p className="px-2 py-1.5 text-text-2">
        {field.name} of {count(kind, rows.length)}
      </p>
      <NewValue field={field} save={save} />
    </>
  );
}

/** An amount needs its currency in a column of its own, because deals can have different ones. */
const currencyBeside = (path: string) =>
  path === "value" || path === "weighted"
    ? [{ path, name: path === "value" ? "Currency" : "Weighted currency", field: undefined }]
    : [];

/** A CSV of what the table shows. */
export function exportRows(
  data: Data,
  rows: Row[],
  columns: Column[],
  kind: Kind,
  name: string,
): void {
  // Whoever only looks takes nothing out.
  if (looksOnly()) return;
  const fields = columns.flatMap(({ field: path }) => {
    const field = fieldAt(data, kind, path, rows[0]?.list?.id);
    return field ? [{ path, name: field.name, field }, ...currencyBeside(path)] : [];
  });
  const quote = (text: string) => (/[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text);
  const lines = [
    fields.map((one) => quote(one.name)).join(","),
    ...rows.map((row) =>
      fields
        .map(({ path, field }) => {
          const value = valueOf(data, row, path);
          if (!field) return currencyIn(value);
          // Every address and number of a contact, the main one first.
          const many = kind === "person" ? manyOf(path) : undefined;
          return quote(
            many && many !== "companies"
              ? inOrder(row.rec.values, many).join(", ")
              : exportOf(data, field, value),
          );
        })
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
  all = [],
  onAll,
  columns,
  listId,
  name,
  clear,
}: {
  data: Data;
  kind: Kind;
  /** The ticked ones. */
  rows: Row[];
  /** Everything the view shows, of which all can be ticked at once. */
  all?: Row[];
  onAll?: () => void;
  columns: Column[];
  listId?: string | undefined;
  name: string;
  clear: () => void;
}) {
  if (rows.length === 0) return null;
  const refs = rows.map((row) => row.rec.ref);
  const lists = Object.values(data.lists).filter((list) => list.of === kind && list.id !== listId);
  const plain = "font-normal max-sm:size-10";
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-(--th-h) z-30 flex justify-start px-3 pb-3 max-sm:justify-center">
      <div
        role="toolbar"
        aria-label="Selected rows"
        className="surface-pop pop-in pointer-events-auto flex max-w-full items-center gap-0.5 rounded-xl p-1 max-sm:flex-wrap max-sm:justify-center"
      >
        <span className="px-2 font-medium whitespace-nowrap tabular-nums">
          {rows.length.toLocaleString("en-GB")} selected
        </span>
        {onAll && rows.length > 1 && rows.length < all.length && (
          <Button variant="ghost" size="sm" className="font-normal text-text-2" onClick={onAll}>
            Select all {all.length.toLocaleString("en-GB")}
          </Button>
        )}
        <span aria-hidden className="mx-1 h-4 w-px bg-hair-2" />
        <Tool icon={<PencilLine data-changes />} label="Edit a field">
          {(close) => (
            <EditField data={data} kind={kind} rows={rows} listId={listId} close={close} />
          )}
        </Tool>
        <Tool icon={<UserRound data-changes />} label="Assign">
          {(close) => (
            <Pick
              choices={memberChoices()}
              value={[]}
              clear="Nobody"
              onPick={([id]) => {
                close();
                told(
                  id
                    ? `${count(kind, refs.length)} assigned`
                    : `${count(kind, refs.length)} without an owner`,
                  setCells(
                    `Assigned ${count(kind, refs.length)}`,
                    refs.map((ref) => ({ ref, field: "owner", value: id ?? null })),
                  ),
                );
              }}
            />
          )}
        </Tool>
        <Tool icon={<ListPlus data-changes />} label="Add to a list">
          {(close) => (
            <>
              {lists.length > 0 && (
                <Pick
                  choices={lists.map((list) => {
                    const there = list.entries.filter((entry) => refs.includes(entry.ref)).length;
                    return {
                      id: list.id,
                      name: list.name,
                      note: there ? `${String(there)} there` : "",
                    };
                  })}
                  value={[]}
                  onPick={([id]) => {
                    const list = id ? data.lists[id] : undefined;
                    close();
                    if (!list) return;
                    const has = new Set(list.entries.map((entry) => entry.ref));
                    const fresh = refs.filter((ref) => !has.has(ref));
                    if (fresh.length === 0) {
                      toast(`All of them are in ${list.name} already`);
                      return;
                    }
                    told(
                      `${count(kind, fresh.length)} added to ${list.name}`,
                      addToList(list.id, fresh),
                      fresh.length < refs.length
                        ? `${String(refs.length - fresh.length)} were there already`
                        : undefined,
                    );
                  }}
                />
              )}
              <Button
                variant="ghost"
                size="sm"
                className="w-full justify-start font-normal"
                onClick={() => {
                  close();
                  openWindow("new-list", { kind, refs });
                }}
              >
                <Plus data-icon="inline-start" />
                New list of these
              </Button>
            </>
          )}
        </Tool>
        {refs.length === 2 && kind !== "deal" && (
          <Button
            data-changes
            variant="ghost"
            size="sm"
            className={plain}
            aria-label="Merge"
            title="Merge"
            onClick={() => openWindow("merge", { refs })}
          >
            <GitMerge />
            <span className="@max-3xl:hidden">Merge</span>
          </Button>
        )}
        <Button
          data-changes
          variant="ghost"
          size="sm"
          className={plain}
          aria-label="Export"
          title="Export"
          onClick={() => exportRows(data, rows, columns, kind, name)}
        >
          <Download />
          <span className="@max-3xl:hidden">Export</span>
        </Button>
        {listId && (
          <Button
            data-changes
            variant="ghost"
            size="sm"
            className={plain}
            aria-label="Remove from this list"
            title="Remove from this list"
            onClick={() => {
              clear();
              told(
                `${count(kind, refs.length)} removed from ${data.lists[listId]?.name ?? "the list"}`,
                removeFromList(listId, refs),
                "Still in the CRM.",
              );
            }}
          >
            <ListX />
            <span className="@max-3xl:hidden">Remove from list</span>
          </Button>
        )}
        {!listId && (
          <Button
            data-changes
            variant="ghost"
            size="sm"
            className={plain}
            aria-label="Delete"
            title="Delete"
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
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Clear the selection"
          title="Clear the selection  Esc"
          onClick={clear}
        >
          <X />
        </Button>
      </div>
    </div>
  );
}
