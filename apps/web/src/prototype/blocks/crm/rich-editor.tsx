// PROTOTYPE ONLY. The one editor of the CRM: notes, emails and what was said in a call. Headings,
// lists, tick boxes, links and @ for a contact, a company, a deal or a colleague. It reads and
// writes the plain lines of rich-text.ts. Typing "- ", "1. ", "[] " or "# " starts a line of that
// kind, and Enter on an empty one ends it.
import { Popover as Floating } from "@base-ui/react/popover";
import {
  AtSign,
  Bold,
  Heading,
  Italic,
  Link,
  List,
  ListChecks,
  ListOrdered,
  type LucideIcon,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
  type Ref as ReactRef,
} from "react";

import { cn } from "@/lib/utils";

import { PEOPLE } from "../../data";
import { inNewTab, openRecord } from "../../nav";
import { Button } from "../../ui/button";
import { Input } from "../../ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "../../ui/popover";
import { MemberMark, RecordMark } from "./marks";
import { recordIn, recordsOf, useCrm } from "./model";
import { htmlOf, mentionHtml, toBody, toHtml, type HtmlLine, type LineKind } from "./rich-text";

/** How the lines look, the same to read and to write. */
const LOOK = cn(
  "leading-relaxed wrap-anywhere text-(--prose)",
  "[&>*+*]:mt-2 [&>h2]:type-title [&>h2]:text-[0.9375rem] [&>h2]:text-foreground [&>*+h2]:mt-(--space-4) [&>h3]:font-semibold [&>h3]:text-foreground [&>*+h3]:mt-(--space-3)",
  "[&>ul]:flex [&>ul]:flex-col [&>ul]:gap-1 [&>ol]:flex [&>ol]:flex-col [&>ol]:gap-1 [&_li]:relative [&_li]:pl-5.5",
  "[&>ul:not([data-todo])>li]:before:absolute [&>ul:not([data-todo])>li]:before:top-[0.62em] [&>ul:not([data-todo])>li]:before:left-2 [&>ul:not([data-todo])>li]:before:size-1 [&>ul:not([data-todo])>li]:before:rounded-full [&>ul:not([data-todo])>li]:before:bg-text-3",
  "[&>ol]:[counter-reset:step] [&>ol>li]:[counter-increment:step] [&>ol>li]:before:absolute [&>ol>li]:before:left-0 [&>ol>li]:before:w-4 [&>ol>li]:before:text-right [&>ol>li]:before:text-text-3 [&>ol>li]:before:tabular-nums [&>ol>li]:before:content-[counter(step)]",
  "[&>ul[data-todo]>li]:before:absolute [&>ul[data-todo]>li]:before:top-[0.22em] [&>ul[data-todo]>li]:before:left-0 [&>ul[data-todo]>li]:before:grid [&>ul[data-todo]>li]:before:size-3.5 [&>ul[data-todo]>li]:before:cursor-default [&>ul[data-todo]>li]:before:place-items-center [&>ul[data-todo]>li]:before:rounded-(--r-sm) [&>ul[data-todo]>li]:before:border [&>ul[data-todo]>li]:before:border-hair-3 [&>ul[data-todo]>li]:before:text-[9px] [&>ul[data-todo]>li]:before:leading-none [&>ul[data-todo]>li]:before:font-bold [&>ul[data-todo]>li]:before:content-['']",
  "[&_li[data-done=true]]:text-text-3 [&_li[data-done=true]]:line-through [&_li[data-done=true]]:before:border-transparent! [&_li[data-done=true]]:before:bg-mark-green! [&_li[data-done=true]]:before:text-background [&_li[data-done=true]]:before:content-['✓']!",
  "[&_a]:cursor-pointer [&_a]:rounded-sm [&_a]:text-foreground [&_a]:underline [&_a]:decoration-foreground/25 [&_a]:underline-offset-[3px] [&_a]:outline-none [&_a:hover]:decoration-foreground [&_a:focus-visible]:ring-2 [&_a:focus-visible]:ring-ring [&_b]:font-semibold [&_b]:text-foreground",
  "[&_a[data-ref]]:rounded-(--r-sm) [&_a[data-ref]]:bg-(--wash-on) [&_a[data-ref]]:px-1 [&_a[data-ref]]:py-px [&_a[data-ref]]:font-medium [&_a[data-ref]]:whitespace-nowrap [&_a[data-ref]]:no-underline [&_a[data-ref]:hover]:bg-(--wash-press)",
);

const openRef = (target: EventTarget, newTab = false): boolean => {
  const ref = target instanceof Element && target.closest<HTMLElement>("[data-ref]")?.dataset.ref;
  if (!ref) return false;
  if (!ref.startsWith("member:")) openRecord(ref, { newTab });
  return true;
};

/** A text to read. */
export function RichText({ body, className }: { body: string; className?: string }) {
  const html = useMemo(() => ({ __html: toHtml(body) }), [body]);
  return (
    // The links in it are what somebody presses, and each of them takes the keyboard itself.
    <div
      role="presentation"
      className={cn(LOOK, className)}
      dangerouslySetInnerHTML={html}
      onClick={(event) => {
        if (openRef(event.target, inNewTab(event))) event.stopPropagation();
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter" && openRef(event.target)) event.stopPropagation();
      }}
    />
  );
}

// ---------------------------------------------------------------- the lines in the page

const BLOCKS = "p, h2, h3, li";
const kindOfLine = (line: Element): LineKind => {
  if (line.tagName !== "LI")
    return line.tagName === "H2" ? "h2" : line.tagName === "H3" ? "h3" : "p";
  const list = line.parentElement;
  return list?.tagName === "OL" ? "ol" : list?.hasAttribute("data-todo") ? "todo" : "ul";
};
const elementsOf = (root: HTMLElement): HTMLElement[] =>
  [...root.children].flatMap((child) =>
    child.tagName === "UL" || child.tagName === "OL"
      ? ([...child.children] as HTMLElement[])
      : [child as HTMLElement],
  );
const readLines = (root: HTMLElement): HtmlLine[] =>
  elementsOf(root).map((line) => ({
    kind: kindOfLine(line),
    html: line.innerHTML === "<br>" ? "" : line.innerHTML,
    done: line.dataset.done === "true",
  }));

function inlineOf(node: Node): string {
  let text = "";
  for (const child of node.childNodes) {
    if (child instanceof Text) text += child.data.replace(/\u00a0/g, " ");
    else if (child instanceof HTMLElement) {
      const inside = inlineOf(child);
      const { tagName } = child;
      if (tagName === "BR") text += child.nextSibling ? "\n" : "";
      else if (child.dataset.ref) text += `@[${inside}](${child.dataset.ref})`;
      else if (tagName === "A") {
        const address = child.getAttribute("href") ?? "";
        text += inside === address ? inside : `[${inside}](${address})`;
      } else if (!inside.trim()) text += inside;
      else if (tagName === "B" || tagName === "STRONG") text += `**${inside}**`;
      else if (tagName === "I" || tagName === "EM") text += `*${inside}*`;
      else text += inside;
    }
  }
  return text;
}
const bodyOf = (root: HTMLElement): string =>
  toBody(
    elementsOf(root).map((line) => ({
      kind: kindOfLine(line),
      text: inlineOf(line),
      done: line.dataset.done === "true",
    })),
  );

type Caret = { line: number; at: number };
function caretIn(root: HTMLElement): Caret | null {
  const selection = root.ownerDocument.getSelection();
  const node = selection?.focusNode;
  if (!selection || !node || !root.contains(node)) return null;
  const element = (node instanceof Element ? node : node.parentElement)?.closest(BLOCKS);
  const line = elementsOf(root).findIndex((entry) => entry === element);
  if (!element || line === -1) return { line: 0, at: 0 };
  const range = root.ownerDocument.createRange();
  range.selectNodeContents(element);
  range.setEnd(node, selection.focusOffset);
  return { line, at: range.toString().length };
}
function putCaret(root: HTMLElement, { line, at }: Caret): void {
  const element = elementsOf(root)[line] ?? elementsOf(root).at(-1);
  if (!element) return;
  const page = root.ownerDocument;
  const walker = page.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  let left = at;
  let node = walker.nextNode() as Text | null;
  while (node && left > node.length) {
    left -= node.length;
    node = walker.nextNode() as Text | null;
  }
  const range = page.createRange();
  if (node && !node.parentElement?.closest("[data-ref]")) range.setStart(node, left);
  else if (node) range.setStartAfter(node.parentElement?.closest("[data-ref]") ?? node);
  else range.selectNodeContents(element);
  range.collapse(!node ? at === 0 : true);
  const selection = page.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
}

// ---------------------------------------------------------------- the editor

export type EditorHandle = { focus: () => void; set: (body: string) => void };
type State = { kind: LineKind; bold: boolean; italic: boolean };
type Asking = { text: string; box: DOMRect };

export function RichEditor({
  value,
  onChange,
  onLeave,
  onSubmit,
  label,
  placeholder = "",
  autoFocus = false,
  className,
  handle,
  children,
}: {
  /** What it starts with. A change from outside is taken over while nobody types in it. */
  value: string;
  onChange?: ((body: string) => void) | undefined;
  /** Somebody left it, or it is about to go away. */
  onLeave?: ((body: string) => void) | undefined;
  /** ⌘ Enter. */
  onSubmit?: (() => void) | undefined;
  label: string;
  placeholder?: string;
  autoFocus?: boolean;
  className?: string;
  handle?: ReactRef<EditorHandle>;
  /** Gets the tools, so that they can stand over or under the text. */
  children?: (tools: ReactNode, editor: ReactNode) => ReactNode;
}) {
  const data = useCrm();
  const root = useRef<HTMLDivElement>(null);
  const kept = useRef(value);
  const past = useRef<{ html: string; caret: Caret; when: number }[]>([]);
  const ahead = useRef<{ html: string; caret: Caret; when: number }[]>([]);
  const [empty, setEmpty] = useState(!value.trim());
  const [state, setState] = useState<State>({ kind: "p", bold: false, italic: false });
  const [asking, setAsking] = useState<Asking | null>(null);
  const [row, setRow] = useState(0);
  const leave = useRef(onLeave);
  const change = useRef(onChange);
  useEffect(() => {
    leave.current = onLeave;
    change.current = onChange;
  });

  const load = useCallback((body: string) => {
    if (!root.current) return;
    root.current.innerHTML = toHtml(body);
    kept.current = body;
    past.current = [];
    ahead.current = [];
    setEmpty(!body.trim());
  }, []);
  const first = useRef({ value, autoFocus });
  useLayoutEffect(() => {
    load(first.current.value);
    if (first.current.autoFocus && root.current) {
      root.current.focus({ preventScroll: true });
      putCaret(root.current, { line: 9999, at: 9999 });
    }
    const page = root.current?.ownerDocument;
    page?.execCommand("defaultParagraphSeparator", false, "p");
    const element = root.current;
    // Leaving the page with a key is leaving the text too.
    return () => {
      if (element && page?.activeElement === element) leave.current?.(bodyOf(element));
    };
    // It only starts from its value. What comes later is handled below.
  }, [load]);
  useEffect(() => {
    const element = root.current;
    if (!element || value === kept.current || element.ownerDocument.activeElement === element)
      return;
    load(value);
  }, [value, load]);
  useImperativeHandle(handle, () => ({
    focus: () => {
      if (!root.current) return;
      root.current.focus();
      putCaret(root.current, { line: 9999, at: 9999 });
    },
    set: load,
  }));

  /** What it looks like now, before something changes it. */
  const remember = (always = true) => {
    if (!root.current) return;
    const now = Date.now();
    const last = past.current.at(-1);
    if (!always && last && now - last.when < 700) return;
    const html = root.current.innerHTML;
    if (last?.html !== html)
      past.current.push({ html, caret: caretIn(root.current) ?? { line: 0, at: 0 }, when: now });
    ahead.current = [];
  };
  const look = () => {
    const element = root.current;
    const page = element?.ownerDocument;
    const node = page?.getSelection()?.anchorNode;
    if (!element || !page || !node || !element.contains(node)) return;
    const line = (node instanceof Element ? node : node.parentElement)?.closest(BLOCKS);
    setState({
      kind: line ? kindOfLine(line) : "p",
      bold: page.queryCommandState("bold"),
      italic: page.queryCommandState("italic"),
    });
  };
  const said = () => {
    if (!root.current) return;
    const body = bodyOf(root.current);
    kept.current = body;
    setEmpty(!root.current.textContent?.trim() && !root.current.querySelector("li, h2, h3"));
    change.current?.(body);
    look();
  };
  const rebuild = (lines: HtmlLine[], caret: Caret) => {
    if (!root.current) return;
    root.current.innerHTML = htmlOf(lines);
    putCaret(root.current, caret);
    said();
  };
  const step = (from: typeof past, to: typeof past) => {
    const entry = from.current.pop();
    if (!entry || !root.current) return;
    to.current.push({
      html: root.current.innerHTML,
      caret: caretIn(root.current) ?? entry.caret,
      when: Date.now(),
    });
    root.current.innerHTML = entry.html;
    putCaret(root.current, entry.caret);
    said();
  };

  /** Turn the lines that are chosen into another kind, or back. */
  const turn = (kind: LineKind) => {
    const element = root.current;
    const selection = element?.ownerDocument.getSelection();
    if (!element || !selection) return;
    element.focus({ preventScroll: true });
    remember();
    const caret = caretIn(element) ?? { line: 0, at: 0 };
    const chosen = elementsOf(element).map(
      (line, index) => index === caret.line || selection.containsNode(line, true),
    );
    const lines = readLines(element);
    const back = lines.every((line, index) => !chosen[index] || line.kind === kind);
    rebuild(
      lines.map((line, index) => (chosen[index] ? { ...line, kind: back ? "p" : kind } : line)),
      caret,
    );
  };
  const mark = (what: "bold" | "italic") => {
    root.current?.focus({ preventScroll: true });
    remember();
    root.current?.ownerDocument.execCommand(what);
    said();
  };

  // ---- @

  const people = useMemo(() => {
    if (!asking) return [];
    const words = asking.text.toLowerCase().split(/\s+/).filter(Boolean);
    const all = [
      ...PEOPLE.map((person) => ({
        ref: `member:${person.id}`,
        name: person.name,
        note: "Your team",
      })),
      ...(["person", "company", "deal"] as const).flatMap((kind) =>
        recordsOf(data, kind).map((rec) => ({
          ref: rec.ref,
          name: rec.name,
          note:
            kind === "person" ? (recordIn(data, String(rec.values.company ?? ""))?.name ?? "") : "",
        })),
      ),
    ];
    const starts = (name: string) => (name.toLowerCase().startsWith(words[0] ?? "") ? 0 : 1);
    return all
      .filter(({ name }) => {
        const parts = name.toLowerCase().split(/\s+/);
        return words.every((word) => parts.some((part) => part.startsWith(word)));
      })
      .sort((a, b) => (words.length ? starts(a.name) - starts(b.name) : 0))
      .slice(0, 7);
  }, [asking, data]);

  /** What was typed after the last @ of this line. */
  const listen = () => {
    const element = root.current;
    const selection = element?.ownerDocument.getSelection();
    const node = selection?.focusNode;
    if (!element || !selection?.isCollapsed || !(node instanceof Text) || !element.contains(node))
      return setAsking(null);
    const before = node.data.slice(0, selection.focusOffset);
    const found = /(?:^|[\s(])@([\p{L}\p{N}&.' -]{0,28})$/u.exec(before);
    if (!found) return setAsking(null);
    const range = element.ownerDocument.createRange();
    range.setStart(node, selection.focusOffset - (found[1] ?? "").length - 1);
    range.setEnd(node, selection.focusOffset);
    setRow(0);
    setAsking({ text: found[1] ?? "", box: range.getBoundingClientRect() });
  };
  const mention = (index: number) => {
    const element = root.current;
    const person = people[index];
    const selection = element?.ownerDocument.getSelection();
    const node = selection?.focusNode;
    if (!element || !person || !asking || !selection || !(node instanceof Text)) return;
    remember();
    const end = selection.focusOffset;
    const start = end - asking.text.length - 1;
    const range = element.ownerDocument.createRange();
    range.setStart(node, start);
    range.setEnd(node, end);
    range.deleteContents();
    const holder = element.ownerDocument.createElement("template");
    holder.innerHTML = `${mentionHtml(person.ref, person.name)}\u00a0`;
    const last = holder.content.lastChild;
    range.insertNode(holder.content);
    if (last) range.setStartAfter(last);
    range.collapse(true);
    selection.removeAllRanges();
    selection.addRange(range);
    setAsking(null);
    said();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const element = root.current;
    if (!element || event.nativeEvent.isComposing) return;
    const command = event.metaKey || event.ctrlKey;
    const taken = () => {
      event.preventDefault();
      event.stopPropagation();
    };
    if (asking && people.length > 0) {
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        taken();
        return setRow((row + (event.key === "ArrowDown" ? 1 : people.length - 1)) % people.length);
      }
      if (event.key === "Enter" || event.key === "Tab") {
        taken();
        return mention(row);
      }
      if (event.key === "Escape") {
        taken();
        return setAsking(null);
      }
    }
    if (command && event.key === "Enter") {
      taken();
      if (onSubmit) return onSubmit();
      const caret = caretIn(element);
      const line = caret && elementsOf(element)[caret.line];
      if (line && kindOfLine(line) === "todo") tick(line);
      return;
    }
    if (command && event.key.toLowerCase() === "z") {
      taken();
      return event.shiftKey ? step(ahead, past) : step(past, ahead);
    }
    if (command && (event.key === "b" || event.key === "i")) {
      taken();
      return mark(event.key === "b" ? "bold" : "italic");
    }
    if (event.key === "Escape") {
      taken();
      return element.blur();
    }
    const selection = element.ownerDocument.getSelection();
    if (event.key === "Enter" && !event.shiftKey) {
      taken();
      remember();
      if (!selection?.isCollapsed) element.ownerDocument.execCommand("delete");
      const caret = caretIn(element);
      const line = caret && elementsOf(element)[caret.line];
      const now = element.ownerDocument.getSelection();
      if (!caret || !line || !now?.focusNode) return;
      const lines = readLines(element);
      const old = lines[caret.line];
      if (!old) return;
      if (!line.textContent && old.kind !== "p") {
        lines[caret.line] = { kind: "p", html: "" };
        return rebuild(lines, { line: caret.line, at: 0 });
      }
      const range = element.ownerDocument.createRange();
      range.selectNodeContents(line);
      range.setStart(now.focusNode, now.focusOffset);
      const rest = element.ownerDocument.createElement("div");
      rest.append(range.extractContents());
      const html = rest.innerHTML === "<br>" ? "" : rest.innerHTML;
      lines.splice(
        caret.line,
        1,
        { ...old, html: line.innerHTML },
        { kind: old.kind === "h2" || old.kind === "h3" ? "p" : old.kind, html, done: false },
      );
      return rebuild(lines, { line: caret.line + 1, at: 0 });
    }
    if (event.key === "Backspace" && selection?.isCollapsed) {
      const caret = caretIn(element);
      const lines = readLines(element);
      const line = caret && lines[caret.line];
      if (!caret || !line || caret.at > 0 || line.kind === "p") return;
      taken();
      remember();
      lines[caret.line] = { kind: "p", html: line.html };
      rebuild(lines, caret);
    }
    // Everything else is typing, which the page's own keys must not hear.
    if (!command) event.stopPropagation();
  };
  const tick = (line: HTMLElement) => {
    remember();
    line.dataset.done = String(line.dataset.done !== "true");
    said();
    if (root.current?.ownerDocument.activeElement !== root.current)
      leave.current?.(root.current ? bodyOf(root.current) : "");
  };

  const STARTS: [RegExp, LineKind][] = [
    [/^[-*]\s/, "ul"],
    [/^1[.)]\s/, "ol"],
    [/^\[\s?\]\s/, "todo"],
    [/^##?\s/, "h2"],
    [/^###\s/, "h3"],
  ];
  const onInput = () => {
    const element = root.current;
    if (!element) return;
    // Clearing everything, or pasting, can leave a line without its element.
    const caret = caretIn(element);
    const odd =
      element.childNodes.length === 0 ||
      [...element.childNodes].some(
        (child) => !(child instanceof Element) || !/^(P|H2|H3|UL|OL)$/.test(child.tagName),
      );
    if (odd) {
      const lines: HtmlLine[] = [...element.childNodes].flatMap((child): HtmlLine[] => {
        if (child instanceof Text) return [{ kind: "p", html: child.data }];
        if (!(child instanceof HTMLElement) || child.tagName === "BR") return [];
        const inside = child.querySelectorAll<HTMLElement>("li, p, h2, h3");
        return inside.length > 0
          ? [...inside].map((line) => ({ kind: kindOfLine(line), html: line.innerHTML }))
          : [{ kind: "p", html: child.innerHTML }];
      });
      return rebuild(lines, caret ?? { line: 0, at: 9999 });
    }
    const line = caret && elementsOf(element)[caret.line];
    if (caret && line && kindOfLine(line) === "p") {
      const text = (line.textContent ?? "").replace(/\u00a0/g, " ");
      const start = STARTS.find(([pattern]) => pattern.test(text));
      const length = start?.[0].exec(text)?.[0].length ?? 0;
      if (start && caret.at === length) {
        const first = line.firstChild;
        if (first instanceof Text) first.deleteData(0, length);
        const lines = readLines(element);
        const now = lines[caret.line];
        if (now) lines[caret.line] = { ...now, kind: start[1], done: false };
        return rebuild(lines, { line: caret.line, at: 0 });
      }
    }
    said();
    listen();
  };

  const tools = (
    <Tools
      state={state}
      turn={turn}
      mark={mark}
      root={root}
      remember={remember}
      said={said}
      listen={listen}
    />
  );
  const editor = (
    <div className="relative">
      {empty && placeholder && (
        <p aria-hidden className="pointer-events-none absolute inset-0 leading-relaxed text-faint">
          {placeholder}
        </p>
      )}
      <div
        ref={root}
        role="textbox"
        tabIndex={0}
        aria-multiline
        aria-label={label}
        contentEditable
        suppressContentEditableWarning
        spellCheck={false}
        data-rich=""
        onBeforeInput={() => remember(false)}
        onInput={onInput}
        onKeyDown={onKeyDown}
        onKeyUp={look}
        onMouseUp={look}
        onFocus={look}
        onPaste={(event) => {
          event.preventDefault();
          remember();
          const text = event.clipboardData.getData("text/plain");
          const page = event.currentTarget.ownerDocument;
          if (text.includes("\n")) page.execCommand("insertHTML", false, toHtml(text));
          else page.execCommand("insertText", false, text);
        }}
        onClick={(event) => {
          const { target } = event;
          if (!(target instanceof Element)) return;
          const line = target.closest<HTMLElement>("ul[data-todo] > li");
          if (line && event.clientX < line.getBoundingClientRect().left + 20) return tick(line);
          if (openRef(target, inNewTab(event))) return;
          const link = target.closest("a");
          if (link && (event.metaKey || event.ctrlKey))
            window.open(link.href, "_blank", "noreferrer");
        }}
        onBlur={() => {
          setAsking(null);
          if (root.current) leave.current?.(bodyOf(root.current));
        }}
        className={cn("min-h-[1.625em] outline-none", LOOK, className)}
      />
      <Floating.Root open={asking !== null && people.length > 0}>
        <Floating.Portal>
          <Floating.Positioner
            anchor={asking ? { getBoundingClientRect: () => asking.box } : null}
            align="start"
            sideOffset={4}
            className="isolate z-50"
          >
            <Floating.Popup
              initialFocus={false}
              finalFocus={false}
              role="listbox"
              aria-label="Whom to mention"
              className="flex w-64 flex-col rounded-xl surface-pop p-1 text-sm outline-hidden"
            >
              {people.map((person, index) => {
                const rec = recordIn(data, person.ref);
                return (
                  <button
                    key={person.ref}
                    type="button"
                    role="option"
                    tabIndex={-1}
                    aria-selected={index === row}
                    onMouseDown={(event) => {
                      event.preventDefault();
                      mention(index);
                    }}
                    onMouseMove={() => row !== index && setRow(index)}
                    className={cn(
                      "flex min-h-(--ctl-sm) items-center gap-2 rounded-md px-2 text-left",
                      index === row && "bg-(--wash-on)",
                    )}
                  >
                    {rec ? <RecordMark rec={rec} /> : <MemberMark id={person.ref.slice(7)} />}
                    <span className="truncate">{person.name}</span>
                    <span className="ml-auto max-w-[45%] shrink-0 truncate text-text-3">
                      {person.note}
                    </span>
                  </button>
                );
              })}
            </Floating.Popup>
          </Floating.Positioner>
        </Floating.Portal>
      </Floating.Root>
    </div>
  );
  return children ? children(tools, editor) : editor;
}

// ---------------------------------------------------------------- the tools

function Tool({
  icon: Icon,
  label,
  on = false,
  run,
}: {
  icon: LucideIcon;
  label: string;
  on?: boolean;
  run: () => void;
}) {
  return (
    <Button
      variant="ghost"
      size="icon-xs"
      aria-label={label}
      title={label}
      aria-pressed={on}
      tabIndex={-1}
      onMouseDown={(event) => event.preventDefault()}
      onClick={run}
      className={cn(on && "bg-(--wash-on) [&_svg]:text-foreground!")}
    >
      <Icon />
    </Button>
  );
}

function Tools({
  state,
  turn,
  mark,
  root,
  remember,
  said,
  listen,
}: {
  state: State;
  turn: (kind: LineKind) => void;
  mark: (what: "bold" | "italic") => void;
  root: { current: HTMLDivElement | null };
  remember: () => void;
  said: () => void;
  listen: () => void;
}) {
  const [linking, setLinking] = useState(false);
  const [address, setAddress] = useState("");
  const chosen = useRef<Range | null>(null);
  const insert = (what: string, html = false) => {
    const page = root.current?.ownerDocument;
    root.current?.focus({ preventScroll: true });
    page?.execCommand(html ? "insertHTML" : "insertText", false, what);
  };
  return (
    <div
      data-changes
      role="toolbar"
      aria-label="Text"
      className="flex shrink-0 items-center gap-px"
    >
      <Tool icon={Heading} label="Heading" on={state.kind === "h2"} run={() => turn("h2")} />
      <Tool icon={Bold} label="Bold  ⌘B" on={state.bold} run={() => mark("bold")} />
      <Tool icon={Italic} label="Italic  ⌘I" on={state.italic} run={() => mark("italic")} />
      <Tool icon={List} label="List" on={state.kind === "ul"} run={() => turn("ul")} />
      <Tool
        icon={ListOrdered}
        label="Numbered list"
        on={state.kind === "ol"}
        run={() => turn("ol")}
      />
      <Tool
        icon={ListChecks}
        label="Tick boxes"
        on={state.kind === "todo"}
        run={() => turn("todo")}
      />
      <Popover
        open={linking}
        onOpenChange={(open) => {
          const selection = root.current?.ownerDocument.getSelection();
          if (open)
            chosen.current =
              selection?.rangeCount && root.current?.contains(selection.focusNode)
                ? selection.getRangeAt(0).cloneRange()
                : null;
          setAddress("");
          setLinking(open);
        }}
      >
        <PopoverTrigger
          render={
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label="Link"
              title="Link"
              tabIndex={-1}
              onMouseDown={(event) => event.preventDefault()}
            />
          }
        >
          <Link />
        </PopoverTrigger>
        <PopoverContent align="start" className="w-72">
          <form
            className="flex gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              event.stopPropagation();
              const to = address.trim();
              setLinking(false);
              if (!to || !root.current) return;
              const page = root.current.ownerDocument;
              root.current.focus({ preventScroll: true });
              const selection = page.getSelection();
              if (chosen.current) {
                selection?.removeAllRanges();
                selection?.addRange(chosen.current);
              } else putCaret(root.current, { line: 9999, at: 9999 });
              remember();
              const url = /^(https?:|mailto:)/.test(to) ? to : `https://${to}`;
              if (chosen.current && !chosen.current.collapsed)
                page.execCommand("createLink", false, url);
              else {
                const holder = page.createElement("a");
                holder.href = url;
                holder.textContent = to;
                insert(`${holder.outerHTML}&nbsp;`, true);
              }
              said();
            }}
          >
            <Input
              autoFocus
              aria-label="Address"
              placeholder="halden-robotics.example"
              value={address}
              onChange={(event) => setAddress(event.target.value)}
              className="h-(--ctl-sm)"
            />
            <Button type="submit" size="sm">
              Link
            </Button>
          </form>
        </PopoverContent>
      </Popover>
      <Tool
        icon={AtSign}
        label="Mention  @"
        run={() => {
          const element = root.current;
          if (!element) return;
          if (element.ownerDocument.activeElement !== element) {
            element.focus({ preventScroll: true });
            putCaret(element, { line: 9999, at: 9999 });
          }
          const before = element.ownerDocument.getSelection()?.focusNode?.textContent ?? "";
          insert(before && !/\s$/.test(before) ? " @" : "@");
          listen();
        }}
      />
    </div>
  );
}
