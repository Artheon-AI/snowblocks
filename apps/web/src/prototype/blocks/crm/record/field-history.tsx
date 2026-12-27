// PROTOTYPE ONLY. What stands behind one value: who or what filled it in, what it was before, and
// what can be done with it. It opens from the dots beside the value, or with a right click on it.
import { Calculator, Copy, Eraser, MoreHorizontal, Plus, RotateCcw } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

import { Popover, PopoverContent, PopoverTrigger } from "../../../ui/popover";
import { canEdit, saveValue, told } from "../actions";
import { agoLabel, fullDate, NOW } from "../dates";
import { around, valueOf, type Row } from "../derive";
import { Actor, whoName } from "../marks";
import { manyOf } from "../many";
import {
  blank,
  same,
  setField,
  type Data,
  type Entry,
  type Field,
  type Rec,
  type Who,
} from "../model";
import { isMoney, total } from "../schema";
import { textOf } from "../values";
import { copyText } from "./copy";

/** The changes of one field, newest first. A line that only took another back is not one. */
export const changesOf = (data: Data, rec: Rec, path: string): Entry[] =>
  around(data, rec.ref).history.filter(
    (entry) =>
      entry.ref === rec.ref &&
      entry.what === "changed" &&
      (entry.field === path || (rec.kind === "person" && entry.field === manyOf(path))) &&
      !entry.undoes,
  );

const HOW: Record<Who["type"], string> = {
  person: "Filled in by",
  agent: "Filled in by",
  import: "From the",
  mailbox: "From the",
  block: "From",
  automation: "Filled in by",
};
/** "From the mailbox of Mara Voss", "Changed by Jonas Weber". */
function sourceOf(who: Who, changed: boolean): string {
  if (who.type === "import") return `From the import of ${who.name}`;
  if (who.type === "mailbox") return `From the ${who.name.replace(/^M/, "m")}`;
  return `${changed && who.type !== "block" ? "Changed by" : HOW[who.type]} ${whoName(who)}`;
}
const WORKED: Record<string, string> = {
  value: "The sum of its open deals",
  ends: "The day it was won and the months it runs for",
  created: "The day it was added",
  closed: "The day it was won or lost",
  lostIn: "The stage it stood in before",
  status: "The status of the company",
};

function Line({
  icon,
  children,
  onClick,
}: {
  icon: ReactNode;
  children: ReactNode;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex h-(--ctl-sm) w-full items-center gap-2 rounded-md px-2 text-left outline-none hover:bg-(--wash-hover) focus-visible:ring-2 focus-visible:ring-ring [&>svg]:size-3.5 [&>svg]:text-icon"
    >
      {icon}
      {children}
    </button>
  );
}

export function FieldMenu({
  data,
  row,
  path,
  field,
  open,
  onOpen,
  another,
}: {
  data: Data;
  row: Row;
  path: string;
  field: Field;
  open: boolean;
  onOpen: (open: boolean) => void;
  /** Adding one more, where a contact can have several. */
  another?: { name: string; run: () => void } | undefined;
}) {
  const { rec, entry } = row;
  const value = valueOf(data, row, path);
  const empty = blank(value) || (isMoney(value) && total(value) === 0);
  const text = empty ? "" : textOf(data, field, value);
  const all = changesOf(data, rec, path);
  const [first] = all.filter((one) => !one.undone);
  const editable = canEdit(rec, path, field);
  const listed = path.startsWith("list.");
  const source = first
    ? { who: first.who, at: first.at, changed: !blank(first.from) }
    : {
        who: listed ? (entry?.by ?? rec.by) : rec.by,
        at: listed ? (entry?.added ?? rec.created) : rec.created,
        changed: false,
      };
  // What it was, once for each value, without what it is now.
  const older = all.filter(
    (one, index) =>
      !blank(one.from) &&
      !same(one.from, value) &&
      // What a contact has several of goes back in the history as a whole.
      one.field === path &&
      all.findIndex((other) => same(other.from, one.from)) === index,
  );
  const close = () => onOpen(false);
  return (
    <Popover open={open} onOpenChange={onOpen}>
      <PopoverTrigger
        render={
          <button
            type="button"
            aria-label={`More about ${field.name.toLowerCase()}`}
            title="History and more"
            className={cn(
              "absolute top-1/2 right-0.5 grid size-(--ctl-xs) -translate-y-1/2 place-items-center rounded-md bg-panel text-icon opacity-0 outline-none group-hover/fact:opacity-100 hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring aria-expanded:opacity-100",
              // On a phone there is no hovering.
              "pointer-coarse:opacity-70",
            )}
          />
        }
      >
        <MoreHorizontal className="size-3.5" />
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72 gap-0 p-1">
        <div className="flex items-start gap-2 px-2 py-1.5">
          {field.computed || (path === "status" && !editable) ? (
            <>
              <Calculator className="mt-0.5 size-4 shrink-0 text-icon" aria-hidden />
              <p className="text-pretty text-text-2">
                {WORKED[path] ?? "Calculated from mail and meetings"}
              </p>
            </>
          ) : empty && !first ? (
            <p className="text-text-2">Never filled in</p>
          ) : (
            <>
              <Actor who={source.who} />
              <p className="min-w-0 flex-1 text-pretty">
                {empty ? `Emptied by ${whoName(source.who)}` : sourceOf(source.who, source.changed)}
                <span className="block text-xs text-text-3" title={fullDate(source.at)}>
                  {source.at.startsWith(NOW) ? "Just now" : agoLabel(source.at)}
                </span>
              </p>
            </>
          )}
        </div>
        {(text || (editable && !empty)) && (
          <div className="border-t border-hair pt-1">
            {text && (
              <Line
                icon={<Copy />}
                onClick={() => {
                  close();
                  copyText(text, `${field.name} copied`);
                }}
              >
                Copy
              </Line>
            )}
            {another && (
              <Line
                icon={<Plus />}
                onClick={() => {
                  close();
                  another.run();
                }}
              >
                {another.name}
              </Line>
            )}
            {editable && !empty && field.type !== "status" && (
              <Line
                icon={<Eraser />}
                onClick={() => {
                  close();
                  if (listed || path.includes(".")) saveValue(row, path, null);
                  else told(`${field.name} is empty`, setField(rec.ref, path, null));
                }}
              >
                Empty
              </Line>
            )}
          </div>
        )}
        {older.length > 0 && (
          <div className="mt-1 border-t border-hair pt-1">
            <p className="px-2 pt-1 pb-0.5 text-xs text-text-3">Before</p>
            <ul className="max-h-56 overflow-y-auto">
              {older.map((one) => (
                <li key={one.id} className="group/old flex items-start gap-2 rounded-md px-2 py-1">
                  <span className="min-w-0 flex-1">
                    <span className="line-clamp-2 break-words">
                      {textOf(data, field, one.from) || "Deleted"}
                    </span>
                    <span className="block truncate text-xs text-text-3">
                      Until {agoLabel(one.at).toLowerCase()}, {whoName(one.who)}
                    </span>
                  </span>
                  {editable && (
                    <button
                      type="button"
                      onClick={() => {
                        close();
                        if (path === "stage") saveValue(row, path, one.from);
                        else
                          told(
                            `${field.name} is back to what it was`,
                            setField(rec.ref, path, one.from),
                          );
                      }}
                      className="flex h-(--ctl-xs) shrink-0 items-center gap-1 rounded-md px-1.5 text-xs text-text-2 outline-none hover:bg-(--wash-on) hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <RotateCcw className="size-3" />
                      Restore
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
