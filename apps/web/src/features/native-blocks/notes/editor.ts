import { closeHistory, history } from "prosemirror-history";
import type { Node } from "prosemirror-model";
import { EditorState, type Command } from "prosemirror-state";
import { EditorView, type NodeView } from "prosemirror-view";
import "prosemirror-view/style/prosemirror.css";

import { atOnce, atEnd, editing, look, standing, tick, turn, type Standing } from "./editing";
import { nameIn, type NameOf } from "./names";
import { clipboard } from "./paste";
import { choices, type Choices } from "./choices";
import { read } from "./read";
import { docOf, mentionOf, nodes, writeDoc } from "./schema";
import { takeIn } from "./take-in";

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
/** The tick box at this place of the screen. */
function boxAt({ target, clientX }: MouseEvent) {
  const line = target instanceof Element && target.closest("ul[data-ticks] > li");
  return line && clientX < line.getBoundingClientRect().left + boxWidth ? line : undefined;
}
const isBlank = ({ childCount, firstChild }: Node) =>
  childCount === 1 && firstChild?.type === nodes.paragraph && !firstChild.content.size;

/** An editor for the text of a note, in this element. */
export function edit(place: HTMLElement, wanted: Wanted) {
  let { nameOf } = wanted;
  const mentions = new Set<{ node: Node; dom: HTMLElement }>();
  const say = ({ node, dom }: { node: Node; dom: HTMLElement }) => {
    dom.textContent = nameIn(nameOf, mentionOf(node));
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
  const view: EditorView = new EditorView(
    { mount: place },
    {
      state: EditorState.create({
        doc: docOf(read(wanted.text)),
        plugins: [...editing(), history({ newGroupDelay: piece }), choices],
      }),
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
        if (isOwn) wanted.onChange(writeDoc(view.state.doc));
        if (tr.getMeta(atOnce)) wanted.onLeave();
      },
      handleDOMEvents: {
        // Pressing a box is not writing, so on a phone no keyboard comes up.
        mousedown: (_, event) => {
          if (event.button || !boxAt(event)) return false;
          event.preventDefault();
          return true;
        },
        click: (_, event) => {
          const line = !event.button && boxAt(event);
          if (!line) return false;
          event.preventDefault();
          const at = view.state.doc.resolve(view.posAtDOM(line, 0)).before(1);
          return tick(at)(view.state, (tr) => view.dispatch(tr));
        },
        blur: () => {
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
  /** Take in what was typed a moment ago. The editor looks at it only a little later. */
  const flush = () =>
    (view as unknown as { domObserver: { forceFlush: () => void } }).domObserver.forceFlush();
  return {
    /** What would be saved now. */
    text() {
      if (!view.isDestroyed) flush();
      return writeDoc(view.state.doc);
    },
    /**
     * Say this text from now on, and touch only the lines that differ. False while somebody is in
     * the middle of a letter that takes several keys. `onChange` comes when it is there. `isOwn` is
     * for what they chose themselves, which they can take back.
     */
    take(text: string, isOwn = false) {
      if (view.composing) return false;
      flush();
      // The browser says a moment later where the cursor went. Ask now, or it would go back.
      document.dispatchEvent(new Event("selectionchange"));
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
    rename(now: NameOf) {
      nameOf = now;
      mentions.forEach(say);
    },
    focus() {
      view.dispatch(atEnd(view.state));
      view.focus();
    },
    use: (tool: Tool) => run(tool === "bold" || tool === "italic" ? look(tool) : turn(tool)),
    /** Type an @, for which a list may open. */
    at: () =>
      run(({ selection: { $from }, tr }, dispatch) => {
        const last = $from.parent.textBetween(0, $from.parentOffset, "", " ").at(-1);
        dispatch?.(tr.insertText(last && !/\s/.test(last) ? " @" : "@").scrollIntoView());
        return true;
      }),
    /** Go on where the cursor was. */
    resume: () => view.focus(),
    end() {
      flush();
      view.destroy();
    },
  };
}
