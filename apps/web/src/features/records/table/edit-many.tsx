import { useEffect, useRef, useState, type ReactNode, type SubmitEvent } from "react";

import { Button } from "@/components/ui/button";
import { EditValue } from "@/features/records/edit-value";
import { DeletedField } from "@/features/records/fields/deleted";
import { yesOrNo } from "@/features/records/offer";
import { PickDay } from "@/features/records/pick-day";
import { PickMany, PickOne } from "@/features/records/picker";
import { useCount } from "@/features/records/record-mark";
import { useSource, wordsOf } from "@/features/records/source";
import { whyNoneOf } from "@/features/records/where";
import { useToday } from "@/lib/today";
import { cn } from "@/lib/utils";
import { partsIn, readParts, textIn } from "@/lib/value-parts";
import { isSeveral, ownType, readValue } from "@/sync/records/reading";
import type { Filter } from "@/sync/records/act";
import { isLarge } from "@/sync/records/acts";
import type { Column, FieldType, Problem } from "@/sync/records/types";
import { useColumn, useGoneField } from "@/sync/records/use-records";
import { FieldList } from "./field-list";

/** Whether several records can be given one value here: in every field that one of them can change. */
export function useCanSay(kind: string) {
  const { records } = useSource();
  return (column: string) => {
    const { made, via } = records.column({ kind, column })!;
    // That of the company would change companies, of which many can be the same one.
    return column !== "name" && !made && !via;
  };
}

type About = {
  kind: string;
  column: string;
  ids: string[];
  /** What the list is asked for, if these are all of it. */
  filter?: Filter | undefined;
  close: () => void;
};
/** What an editor below is given. */
type Editor = {
  is: FieldType;
  label: string;
  /** What saying nothing is called where it is one of the choices. Missing where that cannot be. */
  nothing: string | undefined;
  /** Say this in all of them. What was typed stays until that is saved. */
  save: (want: string) => void;
  /** What was sent cannot be read. */
  isWrong: boolean;
  typed: (text?: string) => void;
};

/** One value for all of these, with the editor that its type has. */
export function NewValue({ kind, column, ids, filter, close }: About) {
  const source = useSource();
  const { records, block, canEdit } = source;
  const at = { kind, column };
  // Somebody can change the options while they are open, or delete the field.
  const now = useColumn(records, at);
  const [known, keep] = useState(now);
  if (now && now !== known) keep(now);
  const of = now ?? known!;
  const [refused, setRefused] = useState<Problem>();
  /** What they typed or ticked, for whoever wants to take it along. */
  const [text, setText] = useState("");
  const gone = useGoneField(records, at);
  const isSending = useRef(false);
  const isHere = useRef(true);
  useEffect(() => {
    isHere.current = true;
    return () => void (isHere.current = false);
  }, []);
  const isMarked = refused === "invalid" && editorOf(of) === "box";
  const problem = !canEdit ? "forbidden" : now ? refused : "field_gone";

  const save = (want: string) => {
    if (isSending.current || !canEdit || !now) return;
    if (block.choose?.(ids, at, want, filter)) return close();
    // Nothing was typed there that somebody could lose, so the messages say the rest.
    if (editorOf(of) === "list") {
      close();
      records.editAll(ids, at, want, { filter });
      return;
    }
    isSending.current = true;
    setRefused(undefined);
    records.editAll(ids, at, want, {
      filter,
      saved: () => isHere.current && close(),
      refused(why) {
        isSending.current = false;
        if (isHere.current) setRefused(why);
        return isHere.current;
      },
    });
  };
  if (now && isLarge(ids) && !records.takesMany(at))
    return <p className="p-2 text-pretty text-text-2">{whyNoneOf("too_many", now.label)}</p>;
  const nothing = of.needed ? undefined : of.is.type === "person" ? "Nobody" : "Leave empty";
  return (
    <>
      <Asked
        {...{ kind, column, of, nothing, save }}
        isWrong={isMarked}
        typed={(text = "") => {
          setRefused(undefined);
          setText(text);
        }}
      />
      {gone && <DeletedField {...{ gone }} text={wordsOf(source, of.is, text)} className="p-2" />}
      {!gone && problem && !isMarked && (
        <p role="alert" className="px-2 py-1.5 text-pretty text-destructive">
          {problem === "forbidden"
            ? "Nothing was changed. You can no longer change records."
            : `Nothing was changed. ${whyNoneOf(problem, of.label)}`}
        </p>
      )}
    </>
  );
}

/** Which editor a cell has here: ticks, a list of which one press is all of it, or something to type in. */
function editorOf({ is, all }: Column) {
  if (isSeveral(is) || all) return "ticks";
  if (ownType(is) === "rating") return "list";
  switch (is.type) {
    case "choice":
    case "person":
    case "link":
    case "yes_no":
      return "list";
    case "date":
      return "day";
    case "money":
      // A field that the team added has one amount, and the value of a deal four parts.
      return ownType(is) ? "box" : "amount";
    default:
      return "box";
  }
}

function Asked({
  kind,
  column,
  of,
  ...editor
}: { kind: string; column: string; of: Column } & Omit<Editor, "is" | "label">) {
  const { records, zone } = useSource();
  const today = useToday(zone);
  const { is, label } = of;
  const props = { ...editor, is, label };
  const { nothing, save } = editor;
  switch (editorOf(of)) {
    case "ticks":
      return <Several {...props} {...{ kind, of }} />;
    case "list":
      return is.type === "yes_no" ? (
        <PickOne {...{ label }} is={yesOrNo} choose={save} />
      ) : (
        <PickOne {...{ is, label, nothing }} choose={save} />
      );
    case "day": {
      const days = records.daysOf({ kind, column }, today);
      return (
        <PickDay
          {...{ label, days }}
          value=""
          isPast={!!days.last}
          nothing={nothing && "No date"}
          read={editor.typed}
          pick={save}
        />
      );
    }
    case "amount":
      return is.type === "money" && <Amount {...props} is={is} />;
    default:
      return <Typed {...props} />;
  }
}

/** Nobody empties a field for hundreds without reading it. */
const saysOf = (isEmpty: boolean) => (isEmpty ? "Empty" : "Change");
const AtTheEnd = ({ children }: { children: ReactNode }) => (
  <div className="flex justify-end p-1.5">{children}</div>
);

/** What is ticked takes the place of everything that was there. */
function Several({ is, label, save, typed, kind, of }: Editor & { kind: string; of: Column }) {
  const { records } = useSource();
  const [value, setValue] = useState<string[]>([]);
  const field = records.fields(kind)?.find(({ field }) => field === of.asks);
  const most = field?.most ?? 1;
  return (
    <>
      <PickMany
        sets
        {...{ is, label, value, most }}
        full={`${String(most)} are the most.`}
        pick={(next) => {
          setValue(next);
          typed(next.join("\n"));
        }}
      />
      <AtTheEnd>
        <Button size="sm" className="max-sm:h-11" onClick={() => save(value.join("\n"))}>
          {saysOf(!value.length)}
        </Button>
      </AtTheEnd>
    </>
  );
}

/** What a deal is worth, in its four fields. */
function Amount({
  is,
  save,
  typed,
}: Omit<Editor, "is"> & { is: Extract<FieldType, { type: "money" }> }) {
  const [parts, setParts] = useState(() => partsIn("", is.currencies));
  const read = readParts(parts);
  const isUnread =
    "wrong" in read || (!!read.value?.currency && !is.currencies.includes(read.value.currency));
  const text = textIn(parts);
  // The fields say themselves what is wrong with them.
  const done = () => isUnread || save(text);
  return (
    <>
      <div className="p-1.5">
        <EditValue
          {...{ parts, done }}
          currencies={is.currencies}
          change={(next) => {
            setParts(next);
            typed(textIn(next));
          }}
        />
      </div>
      <AtTheEnd>
        <Button size="sm" className="max-sm:h-11" onClick={done}>
          {saysOf(!text)}
        </Button>
      </AtTheEnd>
    </>
  );
}

/** Anything that is written. */
function Typed({ is, label, save, typed, isWrong }: Editor) {
  const today = useToday(useSource().zone);
  const [text, setText] = useState("");
  const [isUnread, setUnread] = useState(false);
  const box = {
    "aria-label": label,
    "aria-invalid": isUnread || isWrong,
    placeholder: label,
    autoFocus: true,
    autoComplete: "off",
    value: text,
    onChange: ({ target }: { target: { value: string } }) => {
      setText(target.value);
      setUnread(false);
      typed(target.value);
    },
    className:
      "surface-field w-full min-w-0 rounded-lg px-2.5 outline-offset-1 focus-visible:outline-2 aria-invalid:border-destructive max-sm:text-base",
  };
  const send = () => (readValue(is, text, { today }) === undefined ? setUnread(true) : save(text));
  return (
    <form
      noValidate
      className="flex items-end gap-2 p-1.5"
      onSubmit={(event: SubmitEvent<HTMLFormElement>) => {
        event.preventDefault();
        send();
      }}
    >
      {is.type === "text" && is.lines ? (
        <textarea
          {...box}
          rows={1}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
            event.preventDefault();
            send();
          }}
          className={cn(
            box.className,
            "field-sizing-content max-h-40 min-h-(--ctl) resize-none py-1.5 max-sm:min-h-11",
          )}
        />
      ) : (
        <input {...box} className={cn(box.className, "h-(--ctl) max-sm:h-11")} />
      )}
      <Button type="submit" className="max-sm:h-11">
        {saysOf(!text.trim())}
      </Button>
    </form>
  );
}

/** A field first, and then what it says in all of them. */
export function EditField({ kind, ids, filter, close }: Omit<About, "column">) {
  const { records } = useSource();
  const canSay = useCanSay(kind);
  const count = useCount(kind);
  const [field, setField] = useState<{ column: string; label: string }>();
  const now = useColumn(records, { kind, column: field?.column ?? "name" });
  if (!field)
    return (
      <FieldList
        {...{ kind }}
        search="Which field"
        only={canSay}
        pick={(column) => setField({ column, label: records.column({ kind, column })!.label })}
      />
    );
  return (
    <>
      <p className="mb-2.5 px-2 py-1.5 text-text-2">
        {now?.label ?? field.label} of {count(ids.length)}
      </p>
      <NewValue {...{ kind, ids, filter, close }} column={field.column} />
    </>
  );
}
