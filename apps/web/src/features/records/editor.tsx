import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type RefObject,
} from "react";

import { cn } from "@/lib/utils";
import { ownType, readValue } from "@/sync/records/reading";
import type { FieldType } from "@/sync/records/types";
import { useCell, useColumn, useOf } from "@/sync/records/use-records";
import { useToldDeleted } from "./fields/deleted";
import type { EditorProps, Leaving } from "./leaving";
import { needsYou } from "./notice";
import { Picker } from "./picker";
import { EditDay, EditLinks, EditMoney } from "./pop-editor";
import { invalid } from "./refused";
import { useSource } from "./source";
import { pastedValue } from "./table/clipboard";
import { isChosen } from "./way";

const keyboards: Partial<Record<FieldType["type"], "email" | "tel" | "url" | "decimal">> = {
  ...{ email: "email", phone: "tel", website: "url", domain: "url", profile: "url" },
  number: "decimal",
};

/** Changes one value where it stands. The type of its field decides how. */
export function Editor(props: EditorProps) {
  const { records } = useSource();
  const { is, isAll } = useColumn(records, props.at)!;
  // What somebody typed stays on the screen with the reason.
  useToldDeleted(props.at, () => !needsYou(records.cell(props.at)));
  // Whoever types over an amount goes on with the text, and so does whoever has to repair one.
  const [isTyped] = useState(() => !!records.cell(props.at).state);
  if (isAll) return <EditLinks {...props} />;
  if (isChosen(is)) return <Picker {...props} />;
  if (is.type === "date") return <EditDay {...props} is={is} />;
  if (is.type === "money" && !isTyped && !ownType(is)) return <EditMoney {...props} is={is} />;
  return <Typed {...props} is={is} />;
}

const looks = {
  // The cell around it has the outline.
  cell: "w-full min-w-0 bg-popover px-2 font-normal outline-none",
  page: "w-full min-w-0 rounded-md bg-popover px-2 outline-2 -outline-offset-2 outline-ring",
  title: "block w-full min-w-0 rounded-md bg-popover px-1.5 outline-2 outline-ring",
  about: "block w-full min-w-0 rounded-md bg-popover px-1.5 outline-2 outline-ring",
};

function Typed({ at, label, place, hint, leave, controlRef, is }: EditorProps & { is: FieldType }) {
  const { records } = useSource();
  const cell = useCell(records, at);
  const own = useRef<HTMLElement>(null);
  const hasLines = is.type === "text" && is.lines;
  /** A name stands on as many lines as it needs, and is one all the same. */
  const isTall = hasLines || place === "title";
  const isRead = useOf(records, at.id, () => !!records.get(at.id));
  const id = useId();
  /** They wanted to go on, and nobody can read what they typed. So it stays open and says why. */
  const [isStuck, setStuck] = useState(false);
  /** An amount of the team is one number. That of a deal can be longer than its cell. */
  const isLine = is.type === "number" || (is.type === "money" && !!ownType(is));
  const why = isStuck && !needsYou(cell) ? invalid(is, cell.text) : undefined;
  const isUnread = () => {
    const { text, saved } = records.cell(at);
    const before = is.type === "money" ? readValue(is, saved) : undefined;
    return isLine && text !== saved && readValue(is, text, { before }) === undefined;
  };
  useLayoutEffect(() => {
    const element = own.current!;
    if (controlRef) controlRef.current = element;
    element.focus({ preventScroll: true });
    // Whoever opened it types over what is there, and whoever typed goes on.
    if (ownType(is) && element instanceof HTMLInputElement && !records.cell(at).state)
      element.select();
    if (element instanceof HTMLTextAreaElement) element.setSelectionRange(1e6, 1e6);
    // It is about the moment in which it opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function keydown(event: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    const { key, shiftKey } = event;
    const all = event.metaKey || event.ctrlKey;
    let to: Leaving | undefined;
    if (key === "Escape") to = "here";
    // On a page a long text gets another line, because a phone has no other key for it.
    else if (key === "Enter" && !(hasLines && (place === "page" ? !all : shiftKey))) to = "down";
    // From a cell with a question Tab goes to its answers, and on a page to what comes next.
    else if (key === "Tab" && place === "cell" && !needsYou(cell)) to = shiftKey ? "left" : "right";
    // A list or a table around it has other uses for these keys. Those of the page, such as the
    // search, are for the page here too.
    if (key !== "ArrowDown" && !all) event.stopPropagation();
    if (!to) return;
    event.preventDefault();
    if (to !== "here" && isUnread()) return setStuck(true);
    if (key === "Escape") records.cancel(at);
    else records.leave(at);
    leave(to);
  }
  const shared = {
    ...{ "aria-label": label, "aria-invalid": needsYou(cell) || !!why, autoComplete: "off" },
    spellCheck: is.type === "text",
    placeholder: isRead ? hint : "Loading…",
    onKeyDown: keydown,
  };
  if (isTall)
    return (
      <textarea
        ref={own as RefObject<HTMLTextAreaElement>}
        {...shared}
        rows={place === "title" ? 1 : place === "about" ? 2 : place === "cell" ? 4 : 3}
        value={cell.text}
        onChange={({ target }) =>
          // Somebody can paste a name with a new line in it.
          records.type(at, hasLines ? target.value : target.value.replace(/\s*\n\s*/g, " "), true)
        }
        className={cn(
          looks[place],
          "field-sizing-content resize-none placeholder:text-text-3",
          place === "cell"
            ? "absolute top-0 left-0 z-20 max-h-64 min-h-full w-[max(100%,22rem)] rounded-md py-1.5 shadow-(--sh-pop) outline-2 outline-ring outline-solid"
            : place === "page"
              ? "block max-h-[50dvh] py-1"
              : "max-h-[50dvh]",
        )}
      />
    );
  const height = place === "cell" ? "h-full" : "h-(--row-h) max-sm:h-11";
  const input = (
    <input
      ref={own as RefObject<HTMLInputElement>}
      {...shared}
      inputMode={keyboards[is.type]}
      autoCapitalize={is.type === "text" ? undefined : "none"}
      value={cell.text}
      aria-describedby={why && id}
      onChange={(event) => {
        setStuck(false);
        records.type(at, event.target.value, true);
      }}
      onPaste={(event) => {
        const value = is.type === "money" ? pastedValue(event) : undefined;
        if (value !== undefined) records.type(at, value, true);
      }}
      className={cn(
        looks[place],
        height,
        "placeholder:text-text-3",
        why &&
          "relative z-20 rounded-(--r-sm) outline-2 -outline-offset-2 outline-destructive outline-solid",
        place === "cell" && isLine && "text-right tabular-nums",
        // "€1,500 + 600/month for 24 months" is longer than its cell.
        is.type === "money" &&
          !isLine &&
          place === "cell" &&
          "absolute top-0 right-0 z-20 w-[max(100%,15rem)] rounded-(--r-sm) text-right outline-2 -outline-offset-2 outline-ring outline-solid",
      )}
    />
  );
  return (
    <>
      {input}
      {why && (
        <p
          {...{ id }}
          role="alert"
          className={cn(
            "font-normal text-pretty text-destructive",
            place === "cell"
              ? "absolute top-full right-0 z-20 mt-1 w-max max-w-64 rounded-lg border border-hair-2 bg-popover px-2.5 py-1.5 whitespace-normal shadow-(--sh-toast)"
              : "px-2 py-1",
          )}
        >
          {why}
        </p>
      )}
    </>
  );
}
