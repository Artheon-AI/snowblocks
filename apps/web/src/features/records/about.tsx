import { Plus, X } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";

import { ComboboxList, ComboboxRoot, ComboboxTrigger } from "@/components/ui/combobox";
import { cn } from "@/lib/utils";
import { kindsOf } from "@/sync/records/columns";
import type { FieldType, Named } from "@/sync/records/types";
import { useOf, useShown } from "@/sync/records/use-records";
import { useOffer, type Offered } from "./picker";
import { RecordLink } from "./record-link";
import { useShownLines, useSource } from "./source";

export type Link = Extract<FieldType, { type: "link" }>;
const none: string[] = [];
const toAny: Link = { type: "link", kind: "record" };

const any = "contact, company or deal";

/**
 * The records that something is about, each with a link to its page. Whoever may change them takes
 * one off or adds another one. Those in the trash keep their link, and nobody sees them unless
 * `hasTrashed` says so. Then they are faded.
 */
export function About({
  ids: all,
  is,
  most,
  add,
  remove,
  hasTrashed = false,
}: {
  ids: string[];
  /** What the field can lead to. Nothing can be added while nobody knows. */
  is: Link | undefined;
  /** So many can be there. */
  most: number;
  /** Both are missing for whoever only looks. */
  add?: ((one: Named) => void) | undefined;
  remove?: ((id: string) => void) | undefined;
  hasTrashed?: boolean;
}) {
  const { records } = useSource();
  const plus = useRef<HTMLButtonElement>(null);
  const ids = useShownLines(toAny, all.join("\n"), hasTrashed);
  useShown(records, ids);
  if (!ids.length && !add) return null;
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-1">
      {ids.map((id) => (
        <span
          key={id}
          className="flex h-(--ctl-xs) max-w-56 min-w-0 items-center rounded-md bg-(--wash-on) px-1.5 has-[button]:pr-0 max-sm:h-9"
        >
          <Faded id={id}>
            <RecordLink kind="record" id={id} mark className="text-foreground" />
          </Faded>
          {remove && (
            <TakeOff
              id={id}
              act={() => {
                remove(id);
                plus.current?.focus();
              }}
            />
          )}
        </span>
      ))}
      {add && is && all.length < most && (
        <AddOne {...{ is, add, plus }} taken={all} says={!ids.length} />
      )}
    </span>
  );
}

/** Its name says which one, for whoever hears the buttons one after another. */
function TakeOff({ id, act }: { id: string; act: () => void }) {
  const { records } = useSource();
  const name = useOf(records, id, () => records.called(id)) || "No name";
  return (
    <button
      type="button"
      aria-label={`Take off ${name}`}
      title="Take it off"
      onClick={act}
      className="grid h-full w-5 shrink-0 cursor-pointer place-items-center rounded-md text-icon hover:text-foreground max-sm:w-9"
    >
      <X aria-hidden className="size-3" />
    </button>
  );
}

/** The name of a record, which is paler while that is in the trash. */
export function Faded({ id, children }: { id: string; children: ReactNode }) {
  const { records } = useSource();
  const isTrashed = useOf(records, id, () => !!records.get(id)?.trashed_at);
  return (
    <span
      title={isTrashed ? "In the trash" : undefined}
      className={cn("flex min-w-0 items-center", isTrashed && "opacity-60")}
    >
      {children}
      {isTrashed && <span className="sr-only">, in the trash</span>}
    </span>
  );
}

/** The "+" that finds a contact, a company or a deal, whichever of them the field can lead to. */
export function AddOne({
  is,
  taken = none,
  says = false,
  add,
  plus,
  className,
}: {
  is: Link;
  /** These are there already. */
  taken?: string[];
  /** What it adds stands beside the "+". */
  says?: boolean;
  add: (one: Named) => void;
  plus?: RefObject<HTMLButtonElement | null>;
  className?: string;
}) {
  const { records } = useSource();
  const [text, setText] = useState("");
  const [isOpen, setOpen] = useState(false);
  const { items, status } = useOffer(is, text, taken, isOpen);
  const wanted = kindsOf(is).join(" ");
  // What stands behind a name in the list is one of these.
  useEffect(() => {
    if (!isOpen) return;
    for (const kind of wanted.split(" ")) if (!records.fields(kind)) void records.learn(kind);
  }, [records, wanted, isOpen]);
  return (
    <ComboboxRoot
      items={items}
      filter={null}
      value={null}
      autoHighlight={"always" as unknown as boolean}
      open={isOpen}
      inputValue={text}
      onInputValueChange={(next, { reason }) => {
        if (reason === "input-change" || reason === "input-clear") setText(next);
      }}
      onOpenChange={(open) => {
        setOpen(open);
        setText("");
      }}
      onValueChange={(next: Offered | null) => {
        if (next?.kind) add({ kind: next.kind, id: next.value });
      }}
    >
      <ComboboxTrigger
        {...(plus && { ref: plus })}
        aria-label={`Add a ${any}`}
        title={`Add a ${any}`}
        className={cn(
          "flex h-(--ctl-xs) shrink-0 cursor-pointer items-center gap-1 rounded-md px-1 text-text-3 hover:bg-(--wash-on) hover:text-foreground aria-expanded:bg-(--wash-on) max-sm:h-9 max-sm:min-w-9 max-sm:justify-center",
          className,
        )}
      >
        <Plus aria-hidden className="size-3.5" />
        {says && <span className="pr-1">Add a {any}</span>}
      </ComboboxTrigger>
      <ComboboxList
        align="start"
        className="w-72"
        aria-label={`Add a ${any}`}
        search={`Find a ${any}`}
        empty={status && !items.length ? "" : "Nothing found"}
        status={status}
      />
    </ComboboxRoot>
  );
}
