import { closeHistory, history } from "prosemirror-history";
import type { Node } from "prosemirror-model";
import { EditorState, Plugin, type Command } from "prosemirror-state";
import { EditorView, type NodeView } from "prosemirror-view";
import "prosemirror-view/style/prosemirror.css";

import {
  atOnce,
  atEnd,
  catchUp,
  editing,
  flush,
  look,
  standing,
  tick,
  turn,
  type Standing,
} from "./editing";
import { linking, link, type NoLink } from "./linking";
import { nameIn, type InTrash, type NameOf } from "./names";
import { closeNaming, name, naming, type Naming } from "./naming";
import { clipboard } from "./paste";
import { choices, type Choices } from "./choices";
import { read } from "./read";
import { docOf, mentionOf, nodes, writeDoc } from "./schema";
import { spareSpace } from "./spare-space";
import { takeIn } from "./take-in";
import type { Whom } from "./whom";
import { isComposing } from "@/lib/keys";
import { hasPage } from "@/lib/kinds";
import type { Mention } from "./format";

/** Typing is taken back in pieces of this many milliseconds. */
const piece = 700;
/** How wide the place of a tick box is, where a press ticks it. */
const boxWidth = 20;

export type Shown = Standing & { isEmpty: boolean };
export type Tool = Exclude<Standing["kind"], "paragraph" | "subheading"> | "bold" | "italic";
type Wanted = {
  text: string;
  label: string;
  placeholder: string;
  nameOf: NameOf;
  inTrash: InTrash;
  /** The list for an "@". */
  whom: Whom;
  /** Where that list stands now, or nothing while there is none. */
  onNaming: (at: (Naming & { isAbove: boolean }) | undefined) => void;
  /** They pressed a mention or a link. `isApart` is for a tab of its own. */
  onFollow: (to: Mention | { link: string }, isApart: boolean) => void;
  most: number;
  onChange: (text: string) => void;
  /** They left it or ticked a box, so it is to be saved now. */
  onLeave: () => void;
  onTooLong: (length: number) => void;
  onShown: (shown: Shown) => void;
};
export type Editor = ReturnType<typeof edit>;

/** The nearest part of the page that scrolls. */
function scroller(element: Element): Element | null {
  for (let one = element.parentElement; one; one = one.parentElement)
    if (one.scrollHeight > one.clientHeight && /auto|scroll/.test(getComputedStyle(one).overflowY))
      return one;
  return document.scrollingElement;
}
/** The tools can stand over the text, and no cursor goes under them. */
const beside = { top: 56, right: 0, bottom: 8, left: 0 };
/** The tick box at this place of the screen. */
function boxAt({ target, clientX }: MouseEvent) {
  const line = target instanceof Element && target.closest("ul[data-ticks] > li");
  return line && clientX < line.getBoundingClientRect().left + boxWidth ? line : undefined;
}
/** So much room seven rows need. */
const listRoom = () => (matchMedia("(width < 40rem)").matches ? 330 : 240);
/** Who is mentioned at this place of the page, if that leads somewhere, or which link is there. */
function wayAt({ target }: Event, isOpen: (mention: Mention) => boolean) {
  if (!(target instanceof Element)) return undefined;
  const [mention, id] =
    target.closest<HTMLElement>("[data-mention]")?.dataset.mention?.split(":") ?? [];
  if (id) {
    const one = { mention, id } as Mention;
    return hasPage(one.mention) && isOpen(one) ? one : undefined;
  }
  const link = target.closest("a[href]")?.getAttribute("href");
  return link ? { link } : undefined;
}
const isBlank = ({ childCount, firstChild }: Node) =>
  childCount === 1 && firstChild?.type === nodes.paragraph && !firstChild.content.size;

/** An editor for the text of a note, in this element. */
export function edit(place: HTMLElement, wanted: Wanted) {
  let { nameOf, inTrash } = wanted;
  const { whom } = wanted;
  const mentions = new Set<{ node: Node; dom: HTMLElement }>();
  const say = ({ node, dom }: { node: Node; dom: HTMLElement }) => {
    const mention = mentionOf(node);
    const [says, isTrashed] = [nameIn(nameOf, mention), inTrash(mention)];
    if (dom.textContent !== says) dom.textContent = says;
    dom.toggleAttribute("data-opens", hasPage(mention.mention) && nameOf(mention) !== undefined);
    dom.toggleAttribute("data-trashed", isTrashed);
    if (isTrashed) dom.title = "In the trash";
    else dom.removeAttribute("title");
  };
  const mention = (node: Node): NodeView => {
    const dom = document.createElement("span");
    dom.dataset.mention = `${node.attrs.mention}:${node.attrs.id}`;
    dom.contentEditable = "false";
    const one = { node, dom };
    say(one);
    mentions.add(one);
    return { dom, ignoreMutation: () => true, destroy: () => void mentions.delete(one) };
  };

  let shown: Shown | undefined;
  const show = (state: EditorState) => {
    const now = { ...standing(state), isEmpty: isBlank(state.doc) };
    if (shown && Object.entries(now).every(([key, value]) => shown![key as keyof Shown] === value))
      return;
    shown = now;
    wanted.onShown(now);
  };
  let began = 0;
  let hadCursor = false;
  let wasNaming = false;
  /** Tell where the list stands, also after the lines around it moved. */
  const showNaming = () => {
    const now = naming.getState(view.state);
    if (!now && !wasNaming) return;
    if (!now) whom.close();
    else {
      if (!wasNaming) {
        const { top, bottom } = view.coordsAtPos(now.from);
        const height = visualViewport?.height ?? innerHeight;
        isAbove = height - bottom < listRoom() && top > height - bottom;
      }
      whom.ask(now.text, isAbove);
    }
    wasNaming = !!now;
    wanted.onNaming(now && { ...now, isAbove });
  };
  let isAbove = false;
  const closeList = () => {
    if (!view.isDestroyed && naming.getState(view.state)) view.dispatch(closeNaming(view.state));
  };
  /** Put whoever is marked, or in this row, where the "@" is. */
  const choose = (at?: number) => {
    const one = whom.chosen(at);
    const tr = one && name(view.state, one);
    if (!tr) return closeList();
    view.dispatch(tr);
    // What they type next is taken back by itself.
    began = 0;
  };
  /** Enter takes whoever is marked while the list is there. */
  const takes = () => {
    const isOpen = !!naming.getState(view.state) && whom.get().rows.length > 0;
    if (isOpen) choose();
    return isOpen;
  };
  /** The keys of an open list. */
  const ofList = (_: EditorView, event: KeyboardEvent) => {
    const { key, metaKey, ctrlKey, altKey, shiftKey } = event;
    if (isComposing(event) || view.composing || metaKey || ctrlKey || altKey || shiftKey)
      return false;
    if (!naming.getState(view.state) || !whom.get().rows.length) return false;
    if (key === "ArrowDown" || key === "ArrowUp") whom.move(key === "ArrowDown" ? 1 : -1);
    else if (key === "Enter" || key === "Tab") choose();
    else if (key === "Escape") closeList();
    else return false;
    return true;
  };
  const way = (event: Event) => wayAt(event, (one) => nameOf(one) !== undefined);
  /** A link needs a key while one writes, because a press puts the cursor into its words. */
  const follow = (event: MouseEvent) => {
    const to = event.button > 1 ? undefined : way(event);
    const isApart = event.button === 1 || event.metaKey || event.ctrlKey;
    if (!to || ("link" in to && !isApart)) return false;
    event.preventDefault();
    wanted.onLeave();
    wanted.onFollow(to, isApart);
    return true;
  };
  const view: EditorView = new EditorView(
    { mount: place },
    {
      state: EditorState.create({
        doc: docOf(read(wanted.text)),
        plugins: [
          new Plugin({ props: { handleKeyDown: ofList } }),
          ...editing(takes),
          history({ newGroupDelay: piece }),
          ...[choices, naming, linking, spareSpace],
        ],
      }),
      scrollThreshold: beside,
      scrollMargin: beside,
      attributes: {
        role: "textbox",
        "aria-multiline": "true",
        "aria-label": wanted.label,
        "aria-placeholder": wanted.placeholder,
        spellcheck: "false",
        class: "note-text",
      },
      nodeViews: { mention },
      ...clipboard((one) => nameOf(one), wanted.most, wanted.onTooLong),
      dispatchTransaction(tr) {
        const isOwn = tr.docChanged && tr.getMeta("addToHistory") !== false;
        if (isOwn && !view.composing && Date.now() - began > piece) {
          closeHistory(tr);
          began = Date.now();
        }
        view.updateState(view.state.apply(tr));
        show(view.state);
        showNaming();
        if (isOwn) wanted.onChange(writeDoc(view.state.doc));
        if (tr.getMeta(atOnce)) wanted.onLeave();
      },
      handleDOMEvents: {
        // Pressing a box is not writing, so on a phone no keyboard comes up.
        mousedown: (_, event) => {
          const to = way(event);
          const isWay = to && ("link" in to ? event.button === 1 : !event.shiftKey);
          if (event.button > 1 || !(isWay || (!event.button && boxAt(event)))) return false;
          event.preventDefault();
          return true;
        },
        click: (_, event) => {
          const line = !event.button && boxAt(event);
          if (!line) return follow(event);
          event.preventDefault();
          const at = view.state.doc.resolve(view.posAtDOM(line, 0)).before(1);
          return tick(at)(view.state, (tr) => view.dispatch(tr));
        },
        auxclick: (_, event) => follow(event),
        focus: () => {
          hadCursor = true;
          return false;
        },
        blur: () => {
          closeList();
          wanted.onLeave();
          return false;
        },
      },
    },
  );
  // After the editor had its turn: what somebody types is no key of the page.
  const keep = (event: KeyboardEvent) => {
    if (!event.metaKey && !event.ctrlKey) event.stopPropagation();
  };
  view.dom.addEventListener("keydown", keep);
  show(view.state);

  const run = (command: Command) => {
    view.focus();
    command(view.state, (tr) => view.dispatch(tr), view);
  };
  return {
    /** What would be saved now. */
    text() {
      if (!view.isDestroyed) flush(view);
      return writeDoc(view.state.doc);
    },
    /**
     * Say this text from now on, and touch only the lines that differ. False while somebody is in
     * the middle of a letter that takes several keys. `onChange` comes when it is there. `isOwn` is
     * for what they chose themselves, which they can take back.
     */
    take(text: string, isOwn = false) {
      if (view.composing) return false;
      // The cursor would go back otherwise.
      catchUp(view);
      const tr = takeIn(view.state, text);
      if (!tr) return true;
      if (isOwn) closeHistory(tr.setMeta("addToHistory", true));
      const top = () => view.coordsAtPos(view.state.selection.head).top;
      const before = view.hasFocus() ? top() : undefined;
      view.dispatch(tr);
      if (before !== undefined)
        scroller(view.dom)?.scrollBy({ top: top() - before, behavior: "instant" });
      return true;
    },
    /** Show these below their lines. */
    ask(all: Choices) {
      view.dispatch(view.state.tr.setMeta(choices, all).setMeta("addToHistory", false));
    },
    /** The element that somebody writes in. */
    dom: view.dom,
    rename(now: NameOf, trashed: InTrash) {
      [nameOf, inTrash] = [now, trashed];
      mentions.forEach(say);
    },
    focus() {
      view.dispatch(atEnd(view.state));
      view.focus();
    },
    use: (tool: Tool) => run(tool === "bold" || tool === "italic" ? look(tool) : turn(tool)),
    /** Type an "@", which opens the list. Whoever was never in the text goes on at its end. */
    at() {
      if (!hadCursor) view.dispatch(atEnd(view.state));
      run(({ selection: { $from }, tr }, dispatch) => {
        const last = $from.parent.textBetween(0, $from.parentOffset, "", " ").at(-1);
        dispatch?.(tr.insertText(last && !/[\s(]/.test(last) ? " @" : "@").scrollIntoView());
        return true;
      });
    },
    choose,
    closeList,
    /** Where the letter at this place stands on the screen. */
    placeOf(at: number) {
      const { left, top, bottom } = view.coordsAtPos(Math.min(at, view.state.doc.content.size));
      return new DOMRect(left, top, 0, bottom - top);
    },
    /** Remember what is chosen, for a link whose address they type elsewhere. */
    beginLink() {
      catchUp(view);
      if (!hadCursor) view.dispatch(atEnd(view.state));
      view.dispatch(view.state.tr.setMeta(linking, "begin"));
    },
    endLink() {
      if (!view.isDestroyed) view.dispatch(view.state.tr.setMeta(linking, "end"));
    },
    /** Make the link, or say why there is none. */
    link(typed: string): NoLink | undefined {
      const made = link(view.state, typed);
      if (typeof made === "string") return made;
      view.dispatch(made);
      began = 0;
      return undefined;
    },
    /** Go on where the cursor was. */
    resume: () => view.focus(),
    end() {
      flush(view);
      view.destroy();
    },
  };
}
