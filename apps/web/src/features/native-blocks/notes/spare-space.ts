/** The space that stands behind a name or an address that was put there, for whoever types one too. */
import { Plugin, PluginKey, type Transaction } from "prosemirror-state";

/** Where the cursor stands behind it, as long as they did nothing else. */
const spare: Plugin<number | undefined> = new Plugin<number | undefined>({
  key: new PluginKey("spare"),
  state: {
    init: () => undefined,
    apply(tr, now, _, { selection: { empty, from } }) {
      const said = tr.getMeta(spare) as "here" | "used" | undefined;
      if (said) return said === "here" ? from : undefined;
      const isTheirs = tr.getMeta("addToHistory") === false;
      if (now === undefined || (tr.docChanged && !isTheirs)) return undefined;
      return empty && from === tr.mapping.map(now) ? from : undefined;
    },
  },
  props: {
    handleTextInput(view, from, to, text) {
      // A keyboard on the screen can write one that breaks no line.
      if (!/^[ \u00a0]$/.test(text) || from !== to || from !== spare.getState(view.state))
        return false;
      view.dispatch(view.state.tr.setMeta(spare, "used"));
      return true;
    },
  },
});
export const spareSpace = spare;
/** The cursor stands behind one from now on. */
export const withSpare = (tr: Transaction) => tr.setMeta(spare, "here");
