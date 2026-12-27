// PROTOTYPE ONLY. The one registry of field types: how a value is shown, and how it is changed
// where it stands. A table's cell, a board's card, the record page and a form all come here. What a
// value means as text, how it sorts, filters and adds up is in values.ts.
import { Check, ExternalLink, Plus, Star } from "lucide-react";
import { useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";

import { cn } from "@/lib/utils";

import { Checkbox } from "../../ui/checkbox";
import { Popover, PopoverContent, PopoverTrigger } from "../../ui/popover";
import { addLine, addOption, canEdit, finish, lineOf, saveValue, setLine } from "./actions";
import { agoLabel, dayAndTime, dayLabel, daysTo, fullDate } from "./dates";
import { STRENGTHS, valueOf, type Row, type Strength } from "./derive";
import { inOrder, manyOf } from "./many";
import { firstName, MemberMark, OptionMark, RecordLink } from "./marks";
import { blank, stageOf, type Data, type Field, type Money, type Task, type Value } from "./model";
import { memberChoices, optionChoices, Pick, PickDay, PickMoney, PickRecord } from "./pickers";
import { moneyInWords } from "./money";
import { euro, isForeign, isMoney, NO_MONEY, ours, price, total } from "./schema";
import { isLate, optionOf, readValue } from "./values";

// ---------------------------------------------------------------- showing

const BARS: Record<Strength, number> = { None: 0, Weak: 1, Good: 2, Strong: 3 };
export function StrengthMark({ value }: { value: Strength }) {
  return (
    <span className="inline-flex items-center gap-2">
      <span aria-hidden className="flex items-end gap-0.5">
        {STRENGTHS.slice(1).map((name, index) => (
          <span
            key={name}
            className={cn(
              "w-[3px] rounded-full",
              ["h-1.5", "h-2", "h-2.5"][index],
              index < BARS[value] ? "bg-foreground/70" : "bg-(--wash-press)",
            )}
          />
        ))}
      </span>
      <span className={cn(value === "None" && "text-text-3")}>{value}</span>
    </span>
  );
}

/** When something is due: red once it is late, plain today, quiet later. */
export function Due({ day, className }: { day: string | undefined; className?: string }) {
  if (!day) return null;
  const late = isLate(day);
  return (
    <span
      title={fullDate(day)}
      className={cn(
        "shrink-0 whitespace-nowrap tabular-nums",
        late ? "text-destructive" : daysTo(day) === 0 ? "text-foreground" : "text-text-2",
        className,
      )}
    >
      {dayLabel(day)}
    </span>
  );
}

/** The ring that finishes a task. */
export function Tick({ task, className }: { task: Task; className?: string }) {
  const done = task.done !== undefined;
  return (
    <button
      data-fixed
      type="button"
      aria-label={done ? `Reopen ${task.title}` : `Finish ${task.title}`}
      title={done ? "Reopen" : "Finish"}
      onClick={(event) => {
        event.stopPropagation();
        finish(task.id, !done, event.currentTarget.closest("[data-card]") ? "card" : "record");
      }}
      onPointerDown={(event) => event.stopPropagation()}
      className={cn(
        "group/tick relative grid size-4 shrink-0 place-items-center rounded-full border outline-none after:absolute after:-inset-2 max-sm:after:-inset-3.5 focus-visible:ring-2 focus-visible:ring-ring",
        done
          ? "border-transparent bg-mark-green text-background"
          : "border-hair-3 text-transparent hover:border-mark-green hover:text-mark-green",
        className,
      )}
    >
      <Check className="size-2.5" strokeWidth={3} />
    </button>
  );
}

/** Up to five stars, in the ink of the text, because a rating asks for nothing. */
export function Stars({ value }: { value: number }) {
  return (
    <span className="inline-flex gap-0.5" role="img" aria-label={`${String(value)} of 5`}>
      {[1, 2, 3, 4, 5].map((star) => (
        <Star
          key={star}
          aria-hidden
          className={cn(
            "size-3.5",
            star <= value ? "fill-current text-foreground/75" : "text-(--line-3)",
          )}
        />
      ))}
    </span>
  );
}

const href = (type: Field["type"], value: string) =>
  type === "email"
    ? `mailto:${value}`
    : type === "phone"
      ? `tel:${value}`
      : `https://${value.replace(/^https?:\/\//, "")}`;

/** A value as it stands in a cell or a line. `path` only matters for days, which read as "ago". */
export function Show(props: Parameters<typeof One>[0]): ReactNode {
  const { row, path, links, plain } = props;
  // A cell has room for the main address, and says how many more there are.
  const many = row.rec.kind === "person" && !links && !plain ? manyOf(path) : undefined;
  const more = many ? inOrder(row.rec.values, many).length - 1 : 0;
  return more > 0 ? (
    <span className="flex min-w-0 items-center gap-1.5">
      <span className="min-w-0 truncate">
        <One {...props} />
      </span>
      <span className="shrink-0 text-text-3">+{more}</span>
    </span>
  ) : (
    <One {...props} />
  );
}

function One({
  data,
  row,
  path,
  field,
  value = valueOf(data, row, path),
  links = false,
  plain = false,
}: {
  data: Data;
  row: Row;
  path: string;
  field: Field;
  value?: Value;
  /** On a record's own page, addresses can be followed. */
  links?: boolean;
  /** In a button, where nothing else can be pressed. */
  plain?: boolean;
}): ReactNode {
  if (field.type === "step") return <Step data={data} row={row} id={value} />;
  if (field.type === "check")
    return value === true ? <Check className="size-3.5 text-icon" aria-label="Yes" /> : null;
  if (blank(value)) return null;
  switch (field.type) {
    case "status":
    case "select": {
      const option = optionOf(field, value);
      return option ? <OptionMark option={option} /> : null;
    }
    case "multi":
      return (
        <span className="flex min-w-0 items-center gap-2.5">
          {(Array.isArray(value) ? value : []).flatMap((id) => {
            const option = optionOf(field, id);
            return option ? [<OptionMark key={id} option={option} className="shrink-0" />] : [];
          })}
        </span>
      );
    case "rating":
      return <Stars value={Number(value)} />;
    case "user":
      return (
        <span className="inline-flex min-w-0 items-center gap-1.5">
          <MemberMark id={String(value)} />
          <span className="truncate">{firstName(value)}</span>
        </span>
      );
    case "record":
      return <RecordLink to={String(value)} plain={plain} />;
    case "records": {
      const refs = Array.isArray(value) ? value : [];
      return (
        <span className="flex min-w-0 items-center gap-1.5">
          {refs[0] && <RecordLink to={refs[0]} plain={plain} className="shrink" />}
          {refs.length > 1 && <span className="shrink-0 text-text-3">+{refs.length - 1}</span>}
        </span>
      );
    }
    case "money":
      return total(value) === 0 ? null : <span className="tabular-nums">{euro(total(value))}</span>;
    case "value":
      return total(value) === 0 ? null : (
        <span
          className="tabular-nums"
          title={
            isMoney(value) && (value.monthly || isForeign(value))
              ? [moneyInWords(value), isForeign(value) && `${euro(ours(value))} for us`]
                  .filter(Boolean)
                  .join(", ")
              : undefined
          }
        >
          {price(value)}
        </span>
      );
    case "date": {
      const day = String(value);
      const end = path.split(".").at(-1) ?? path;
      const late = end === "close" && isLate(day) && !stageOf(data, row.rec.values.stage)?.end;
      return (
        <span title={fullDate(day)} className={cn("tabular-nums", late && "text-destructive")}>
          {
            // Always with its year, or it reads like the day it was won.
            end === "ends"
              ? `${dayLabel(day).replace(/ \d{4}$/, "")} ${day.slice(0, 4)}`
              : end === "last"
                ? agoLabel(day)
                : end === "next"
                  ? dayAndTime(day)
                  : dayLabel(day)
          }
        </span>
      );
    }
    case "days": {
      const target = stageOf(data, row.rec.values.stage)?.target;
      const slow = target !== undefined && Number(value) > target;
      return (
        <span
          className={cn("tabular-nums", slow && "text-(--yellow)")}
          title={slow ? `Longer than the ${String(target)} days meant for this stage` : undefined}
        >
          {String(value)}
        </span>
      );
    }
    case "strength":
      return value === "None" ? null : <StrengthMark value={value as Strength} />;
    case "number":
      return <span className="tabular-nums">{Number(value).toLocaleString("en-GB")}</span>;
    case "email":
    case "phone":
    case "link":
      return links ? (
        <a
          href={href(field.type, String(value))}
          target="_blank"
          rel="noreferrer"
          onClick={(event) => event.stopPropagation()}
          className="inline-flex max-w-full min-w-0 items-center gap-1 rounded-sm underline decoration-foreground/25 underline-offset-[3px] outline-none hover:decoration-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span className="truncate">{String(value)}</span>
          {field.type === "link" && <ExternalLink className="size-3 shrink-0 text-icon" />}
        </a>
      ) : (
        <span className="truncate">{String(value)}</span>
      );
    default:
      return <span className="truncate">{String(value)}</span>;
  }
}

function Step({ data, row, id }: { data: Data; row: Row; id: Value }) {
  const task = data.tasks[String(id ?? "")];
  if (task)
    return (
      <span className="flex min-w-0 flex-1 items-center gap-2">
        <Tick task={task} />
        <span className="truncate">{task.title}</span>
        <Due day={task.due} className="ml-auto pl-1" />
      </span>
    );
  const open = !stageOf(data, row.rec.values.stage)?.end && !row.rec.values.pausedUntil;
  return open ? <NoStep /> : null;
}

/** An open deal without a next step says so, quietly. */
export function NoStep({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2 text-text-2", className)}>
      <span aria-hidden className="grid size-4 shrink-0 place-items-center">
        <span className="size-1.5 rounded-full bg-mark-amber" />
      </span>
      No next step
    </span>
  );
}

// ---------------------------------------------------------------- changing

export type Close = (move?: "down" | "right" | "left") => void;

type EditorProps = {
  data: Data;
  row: Row;
  path: string;
  field: Field;
  close: Close;
  className?: string;
  /** The first letters, when typing over a cell opened it. They take the place of the value. */
  typed?: string | undefined;
};

const TYPED = new Set<Field["type"]>([
  "text",
  "long",
  "email",
  "phone",
  "link",
  "number",
  "money",
  "step",
]);

/** Changes a value where it stands: a field over the text, or a popover under it. */
export function Editor(props: EditorProps) {
  return TYPED.has(props.field.type) ? <TextEditor {...props} /> : <PopEditor {...props} />;
}

const keysOf = (event: KeyboardEvent, save: () => boolean, close: Close) => {
  if (event.key === "Escape") {
    event.preventDefault();
    event.stopPropagation();
    close();
  } else if (event.key === "Enter" || event.key === "Tab") {
    event.preventDefault();
    event.stopPropagation();
    if (save()) close(event.key === "Enter" ? "down" : event.shiftKey ? "left" : "right");
  } else event.stopPropagation();
};

function TextEditor({ data, row, path, field, close, className, typed }: EditorProps) {
  const value = valueOf(data, row, path);
  const task = field.type === "step" ? data.tasks[String(value ?? "")] : undefined;
  const start =
    field.type === "step"
      ? task
        ? lineOf(task.title, task.due)
        : ""
      : blank(value)
        ? ""
        : String(value);
  const [text, setText] = useState(typed ?? start);
  const [wrong, setWrong] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const left = useRef(false);
  useLayoutEffect(() => {
    input.current?.focus({ preventScroll: true });
    if (typed === undefined) input.current?.select();
  }, [typed]);
  const save = () => {
    if (text.trim() === start) return true;
    if (field.type === "step") {
      if (task) setLine(task.id, text);
      else addLine(text, [row.rec.ref], String(row.rec.values.owner ?? ""));
      return true;
    }
    const next = readValue(field, text);
    if (next === undefined) {
      setWrong(true);
      return false;
    }
    saveValue(row, path, next);
    return true;
  };
  return (
    <input
      ref={input}
      value={text}
      aria-label={field.name}
      aria-invalid={wrong || undefined}
      placeholder={field.type === "step" ? "Send proposal, Friday" : ""}
      onChange={(event) => {
        setText(event.target.value);
        setWrong(false);
      }}
      onPointerDown={(event) => event.stopPropagation()}
      onClick={(event) => event.stopPropagation()}
      onKeyDown={(event) =>
        keysOf(event, save, (move) => {
          left.current = true;
          close(move);
        })
      }
      onBlur={() => {
        if (left.current) return;
        save();
        close();
      }}
      className={cn(
        "absolute inset-0 z-10 w-full rounded-(--r-sm) bg-popover px-2 text-sm text-foreground outline-2 -outline-offset-2 outline-ring outline-solid placeholder:text-faint aria-invalid:outline-destructive",
        (field.type === "number" || field.type === "money") && "text-right tabular-nums",
        className,
      )}
    />
  );
}

function PopEditor({ data, row, path, field, close, typed }: EditorProps) {
  const value = valueOf(data, row, path);
  const [money, setMoney] = useState<Money>(isMoney(value) ? value : NO_MONEY);
  const [many, setMany] = useState<string[]>(Array.isArray(value) ? value : []);
  const picksMany = field.type === "records" || field.type === "multi";
  const save = (next: Value) => {
    saveValue(row, path, next);
    close();
  };
  const leave = () => {
    if (field.type === "value" && JSON.stringify(money) !== JSON.stringify(value))
      saveValue(row, path, money);
    if (picksMany && JSON.stringify(many) !== JSON.stringify(value ?? []))
      saveValue(row, path, many);
    close();
  };
  const one = typeof value === "string" && value ? [value] : [];
  const choices =
    field.type === "user"
      ? memberChoices()
      : field.type === "rating"
        ? [1, 2, 3, 4, 5].map((stars) => ({
            id: String(stars),
            name: "",
            note: String(stars),
            mark: <Stars value={stars} />,
          }))
        : optionChoices(field.options);
  // A choice nobody thought of can be added to a field of the team's own where it is needed.
  const create =
    field.own && (field.type === "select" || field.type === "multi")
      ? { label: "Add", run: (name: string) => addOption(row, path, field, name) }
      : undefined;
  // A stage and a company's status always say something.
  const clear =
    field.type === "status" ? undefined : field.type === "user" ? "Nobody" : "Leave empty";
  return (
    <Popover open onOpenChange={(open) => !open && leave()}>
      <PopoverTrigger
        nativeButton={false}
        tabIndex={-1}
        render={
          <span
            aria-hidden
            className="absolute inset-0 outline-2 -outline-offset-2 outline-ring outline-solid"
          />
        }
      />
      <PopoverContent
        align="start"
        sideOffset={2}
        className={cn(
          field.type === "date" ? "w-60" : field.type === "value" ? "w-56" : "w-60 p-1",
        )}
        onClick={(event) => event.stopPropagation()}
        onPointerDown={(event) => event.stopPropagation()}
        onKeyDown={(event) => event.key !== "Escape" && event.stopPropagation()}
      >
        {field.type === "date" ? (
          <PickDay
            value={typeof value === "string" ? value : undefined}
            onPick={save}
            {...(typed ? { typed } : {})}
          />
        ) : field.type === "value" ? (
          <PickMoney value={money} onChange={setMoney} onDone={leave} />
        ) : field.type === "record" || field.type === "records" ? (
          <PickRecord
            kind={field.to ?? "company"}
            value={picksMany ? many : one}
            many={picksMany}
            onPick={(refs) => (picksMany ? setMany(refs) : save(refs[0] ?? null))}
            {...(typed ? { typed } : {})}
            {...(picksMany ? {} : { clear: `No ${field.name.toLowerCase()}` })}
          />
        ) : (
          <Pick
            choices={choices}
            value={picksMany ? many : field.type === "rating" ? [String(value ?? "")] : one}
            many={picksMany}
            clear={clear}
            create={create}
            search={choices.length > 7 || create !== undefined || typed !== undefined}
            placeholder={create ? "Find or add" : "Search"}
            {...(typed ? { typed } : {})}
            onPick={(ids) =>
              picksMany
                ? setMany(ids)
                : save(field.type === "rating" ? Number(ids[0]) || null : (ids[0] ?? null))
            }
          />
        )}
      </PopoverContent>
    </Popover>
  );
}

// ---------------------------------------------------------------- one line of facts

/** A value on a record's page: a press changes it, and Enter or a press outside keeps it. */
export function Fact({
  data,
  row,
  path,
  field,
  className,
  add = "Add",
}: {
  data: Data;
  row: Row;
  path: string;
  field: Field;
  className?: string;
  /** The words where nothing is filled in. */
  add?: string;
}) {
  const [editing, setEditing] = useState(false);
  const button = useRef<HTMLDivElement>(null);
  const value = valueOf(data, row, path);
  const editable = canEdit(row.rec, path, field);
  if (field.type === "check")
    return (
      <span className="flex min-h-(--row-h) items-center px-2">
        <Checkbox
          checked={value === true}
          aria-label={field.name}
          onCheckedChange={(checked) => saveValue(row, path, checked)}
        />
      </span>
    );
  const start = () => editable && setEditing(true);
  const empty =
    field.type === "step" ? false : blank(value) || (field.type === "value" && total(value) === 0);
  return (
    <div
      ref={button}
      role={editable ? "button" : undefined}
      tabIndex={editable ? 0 : undefined}
      aria-label={editable ? `Change ${field.name.toLowerCase()}` : undefined}
      onClick={start}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget || editing) return;
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          event.stopPropagation();
          start();
        }
      }}
      className={cn(
        "relative flex min-h-(--row-h) min-w-0 items-center rounded-md px-2 outline-none",
        editable && "cursor-text hover:bg-(--wash-on) focus-visible:ring-2 focus-visible:ring-ring",
        className,
      )}
    >
      {empty ? (
        <span className="flex items-center gap-1.5 text-text-3">
          {editable ? (
            <>
              <Plus className="size-3 opacity-0 group-hover/fact:opacity-100" aria-hidden />
              <span className="-ml-4.5 group-hover/fact:ml-0">{add}</span>
            </>
          ) : (
            "None"
          )}
        </span>
      ) : (
        <Show data={data} row={row} path={path} field={field} links />
      )}
      {editing && (
        <Editor
          data={data}
          row={row}
          path={path}
          field={field}
          close={() => {
            setEditing(false);
            button.current?.focus({ preventScroll: true });
          }}
        />
      )}
    </div>
  );
}
