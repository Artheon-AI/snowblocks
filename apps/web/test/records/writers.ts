import { byLines } from "../../src/features/native-blocks/notes/together";
import { createStore } from "../../src/sync/records/store";
import { byValue } from "../../src/sync/records/together";
import type { Problem, RecordData, Writes } from "../../src/sync/records/types";
import { createWriting, type KeptWriting } from "../../src/sync/records/writing";
import { mergeThere } from "../native-blocks/notes/server";
import { settled } from "./page";

const id = "note-1";
type Note = { version: number; title: string; text: string; trashed_at?: string | undefined };
type Answer = Awaited<ReturnType<Writes["write"]>>;

/** One note on a server that saves as `save.rs` does, for several people. */
export function writers(title = "Call", text = "one\n\ntwo\n\nthree") {
  let note: Note | undefined = { version: 1, title, text };
  let revision = 1;
  let life = "first";
  const mark = () => `${life} ${String(revision)}`;
  let done = new Map<string, { request: string; answer: Answer }>();
  const all: { news: () => Promise<void> }[] = [];

  function change(next: Partial<Note>) {
    note = { ...note!, ...next, version: note!.version + 1 };
    revision++;
  }
  const save: Writes["write"] = (operation, _, __, edit) => {
    const known = done.get(operation);
    const request = JSON.stringify(edit);
    if (known)
      return Promise.resolve(
        known.request === request
          ? known.answer
          : { problems: [{ problem: "operation_reused" as Problem }] },
      );
    const refuse = (problem: Problem, field?: string) => ({ problems: [{ problem, field }] });
    if (!note) return Promise.resolve(refuse("missing"));
    if (note.trashed_at) return Promise.resolve(refuse("trashed"));
    const next: Partial<Note> = {};
    let conflicts: ReturnType<typeof mergeThere>["conflicts"] = [];
    for (const one of edit) {
      const [saw, want] = [one.saw, one.want].map((value) => (value as string | null) ?? "") as [
        string,
        string,
      ];
      if (one.field === "title") {
        if (note.title !== saw && note.title !== want)
          return Promise.resolve(refuse("changed", "title"));
        if (want.length > 400) return Promise.resolve(refuse("invalid", "title"));
        next.title = want;
      } else ({ text: next.text, conflicts } = mergeThere(saw, note.text, want));
    }
    if (Object.entries(next).some(([field, is]) => note![field as "text"] !== is)) change(next);
    const answer: Answer = {
      ...{ version: note.version, revision, mark: mark() },
      conflicts: conflicts.map(({ saved = null, want = null, ...one }) => ({
        ...{ field: "text", ...one, saved, want },
      })),
    };
    done.set(operation, { request, answer });
    return Promise.resolve(answer);
  };

  /** Somebody's page. `kept` is what their tab still has after a reload. */
  function page(kept = new Map<string, string>()) {
    const asked: { operation: string; edit: Record<string, unknown>[] }[] = [];
    const heard = { unsaved: 0 };
    /** What becomes of the next requests. */
    let line: "fine" | "loses the request" | "loses the answer" | "waits" = "fine";
    let waiting: (() => void)[] = [];
    let refusal: Answer;
    const store = createStore({
      runs: { take: () => false },
      read: async (ids) => {
        if (line === "loses the request" || line === "loses the answer") return undefined;
        const records = note && ids.includes(id) ? [{ kind: "note", id, name: "", ...note }] : [];
        const all = { records: records as unknown as RecordData[], linked: [], people: [] };
        return Promise.resolve({ revision, mark: mark(), ...all });
      },
      links: () => [],
      workedOut: () => [],
      first: () => {},
      met: () => {},
      changed: (one) => writing.read(one),
    });
    const writing = createWriting({
      store,
      rules: () => ({ title: byValue((text) => text.trim()), text: byLines }),
      async write(operation, kind, of, edit) {
        asked.push({ operation, edit });
        if (line === "loses the request") return undefined;
        if (refusal) return refusal;
        const how = line;
        const answer = await save(operation, kind, of, edit);
        if (how === "waits") await new Promise<void>((go) => waiting.push(go));
        return how === "loses the answer" ? undefined : answer;
      },
      kept: {
        all: () => [...kept.values()].map((one) => JSON.parse(one) as KeptWriting),
        set: (one) => void kept.set(one.id, JSON.stringify(one)),
        delete: (of) => void kept.delete(of),
      },
      counted: () => (heard.unsaved = writing.unsaved()),
    });
    let close: (() => void) | undefined;
    let let_go: (() => void) | undefined;
    let inEditor = "";
    let isComposing = false;
    const one = {
      ...{ asked, kept, heard, writing, store },
      async open() {
        close = writing.open("note", id, "contact-1");
        await settled();
        inEditor = writing.text(id, "text") ?? "";
        let_go = writing.hold(id, "text", {
          text: () => inEditor,
          take(text) {
            if (isComposing) return false;
            inEditor = text;
            return true;
          },
        });
      },
      async leave() {
        close?.();
        let_go?.();
        await settled();
      },
      /** What stands in the editor. */
      sees: () => inEditor,
      type(change: (text: string) => string, tells = true) {
        inEditor = change(inEditor);
        if (tells) writing.type(id, "text", inEditor);
      },
      name: (title: string) => writing.type(id, "title", title),
      title: () => writing.text(id, "title"),
      state: () => writing.state(id),
      questions: () => writing.state(id).questions.text ?? [],
      choose: (choice: "saved" | "mine" | "both", field = "text") =>
        writing.choose(id, field, 0, choice),
      composing: (is: boolean) => void (isComposing = is),
      line: (is: typeof line) => void (line = is),
      refuse: (is: Answer) => void (refusal = is),
      async answers() {
        const now = waiting;
        [waiting, line] = [[], "fine"];
        now.forEach((go) => go());
        await settled();
      },
      async news() {
        const point = store.point();
        if (!point || line === "loses the request" || line === "loses the answer") return;
        const known = [point, ...point.seen].every((seen) => seen.mark.startsWith(life));
        const changed = revision > point.revision ? [{ kind: "note", id }] : [];
        store.hear(point, { revision, mark: mark(), known, changed, many: [] });
        if (!known) writing.restored();
        writing.askAgain();
        await settled();
      },
      /** The tab begins anew with what it kept. A crash does not say so before. */
      reload(isCrash = false) {
        if (!isCrash) writing.flush();
        const next = page(new Map(kept));
        all.splice(all.indexOf(one), 1);
        writing.end(false);
        next.writing.load();
        return next;
      },
    };
    all.push(one);
    return one;
  }
  return {
    page,
    note: () => note,
    /** Somebody without a page, such as an agent. */
    async other(next: Partial<Note>, isHeard = true) {
      change(next);
      if (!isHeard) return;
      await Promise.all(all.map((one) => one.news()));
    },
    async news() {
      await Promise.all(all.map((one) => one.news()));
    },
    async erase() {
      note = undefined;
      revision++;
      await Promise.all(all.map((one) => one.news()));
    },
    /** The database goes back to a copy, in which the note says this. */
    async restore(next: Partial<Note>) {
      note = { ...note!, ...next, version: 1 };
      done = new Map();
      life = "second";
      revision++;
      await Promise.all(all.map((one) => one.news()));
      await settled();
    },
  };
}
