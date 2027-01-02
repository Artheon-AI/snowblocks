import { byLines } from "../../src/features/native-blocks/notes/together";
import { createStore } from "../../src/sync/records/store";
import { byValue } from "../../src/sync/records/together";
import type { Problem, RecordData, Writes } from "../../src/sync/records/types";
import { createWriting } from "../../src/sync/records/writing";
import type { KeptWriting, KeptWritings } from "../../src/sync/records/written";
import { mergeThere } from "../native-blocks/notes/server";
import { settled } from "./page";

type Note = {
  version: number;
  title: string;
  text: string;
  about?: unknown;
  trashed_at?: string | undefined;
};
type Answer = Awaited<ReturnType<Writes["write"]>>;

/** One note on a server that saves as `save.rs` does, for several people. Without a title there is none yet. */
export function writers(title: string | null = "Call", text = "one\n\ntwo\n\nthree") {
  let id = "note-1";
  let note: Note | undefined = title === null ? undefined : { version: 1, title, text };
  /** How many notes were ever added. */
  let added = 0;
  let revision = 1;
  let life = "first";
  const mark = () => `${life} ${String(revision)}`;
  let done = new Map<string, { request: string; answer: Answer }>();
  const all: { news: () => Promise<void> }[] = [];

  function change(next: Partial<Note>) {
    note = { ...note!, ...next, version: note!.version + 1 };
    revision++;
  }
  const isNamed = (who: string, about: unknown) => JSON.stringify(about ?? "").includes(who);
  /** Whom somebody erased while the pages still have them. */
  const erased = new Set<string>();
  const trashed = new Set<string>();
  /** The version from which on a text was written after somebody was erased. */
  let sinceErased = 0;
  const save: Writes["write"] = (operation, _, of, what) => {
    const known = done.get(operation);
    const request = JSON.stringify(what);
    if (known)
      return Promise.resolve(
        known.request === request
          ? known.answer
          : { problems: [{ problem: "operation_reused" as Problem }] },
      );
    const refuse = (problem: Problem, field?: string) => ({ problems: [{ problem, field }] });
    if ("add" in what) {
      const { title, text, about } = what.add as Partial<Note>;
      if (["erased", ...erased].some((who) => isNamed(who, about)))
        return Promise.resolve(refuse("missing", "about"));
      if ([...trashed].some((who) => isNamed(who, about)))
        return Promise.resolve(refuse("trashed", "about"));
      note = { version: 1, title: title ?? "", text: text ?? "", about };
      [id, revision, added] = [of, revision + 1, added + 1];
      const answer: Answer = { version: 1, revision, mark: mark(), conflicts: [] };
      done.set(operation, { request, answer });
      return Promise.resolve(answer);
    }
    const { edit, version = 0 } = what;
    if (!note) return Promise.resolve(refuse("missing"));
    if (note.trashed_at) return Promise.resolve(refuse("trashed"));
    if (version < sinceErased) return Promise.resolve(refuse("erased", edit[0]!.field));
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

  /** Somebody's page. `kept` is what their tab still has after a reload, if it has no real store. */
  function page(kept = new Map<string, string>(), real?: KeptWritings) {
    const asked: ({ operation: string } & Parameters<Writes["write"]>[3])[] = [];
    const heard = { unsaved: 0, began: [] as string[], ended: [] as string[], since: "" };
    /** What becomes of the next requests. */
    let line: "fine" | "loses the request" | "loses the answer" | "waits" = "fine";
    let waiting: (() => void)[] = [];
    let refusal: Answer;
    /** How long a read takes. */
    let reads = 0;
    /** A text with this in it breaks the page. */
    let breaks = "";
    /** So many answers break it. */
    let trips = 0;
    let room: "enough" | "none" | "taken" = "enough";
    let loses: (id?: string) => void = () => {};
    const store = createStore({
      runs: { take: () => false },
      read: async (ids) => {
        if (line === "loses the request" || line === "loses the answer") return undefined;
        if (reads) await new Promise((go) => setTimeout(go, reads));
        // Everybody is there but who was erased.
        const others = ids.filter(
          (one) => one !== id && !one.startsWith("erased") && !erased.has(one),
        );
        const records: object[] = others.map((one) => ({
          ...{ kind: one.split("-")[0], id: one },
          ...(trashed.has(one) && { version: 2, trashed_at: "now" }),
        }));
        if (note && ids.includes(id)) records.push({ kind: "note", id, name: "", ...note });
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
      rules: () => ({
        title: byValue((text) => text.trim()),
        text: {
          ...byLines,
          names(text) {
            if (breaks && text.includes(breaks)) throw new Error("It breaks");
            return text.match(/\b(?:contact|erased)-\d/g) ?? [];
          },
        },
      }),
      began: (operation, { isNew }) =>
        heard.began.push(`${isNew ? "added" : "changed"} ${operation}`),
      ended(operation, mark = "nothing") {
        if (trips-- > 0) throw new Error("It trips");
        heard.ended.push(`${mark} ${operation}`);
      },
      spokeSince: (_, adds) =>
        (heard.since = JSON.stringify(Object.fromEntries(Object.entries(adds)))),
      async write(operation, kind, of, what) {
        asked.push({ operation, ...what });
        if (line === "loses the request") return undefined;
        if (refusal) return refusal;
        const how = line;
        const answer = await save(operation, kind, of, what);
        if (how === "waits") await new Promise<void>((go) => waiting.push(go));
        return how === "loses the answer" ? undefined : answer;
      },
      kept: real ?? {
        set(one) {
          if (room === "none") return "here";
          if (room === "taken") return "lost";
          kept.set(one.id, JSON.stringify(one));
          return "kept";
        },
        delete: (of) => void kept.delete(of),
        watch({ take, lost }) {
          for (const one of [...kept.values()]) take(JSON.parse(one) as KeptWriting, () => {});
          loses = lost;
          return () => {};
        },
      },
      counted: () => (heard.unsaved = writing.unsaved()),
    });
    let close: (() => void) | undefined;
    let let_go: (() => void) | undefined;
    let inEditor = "";
    let isComposing = false;
    const one = {
      ...{ asked, kept, heard, writing, store },
      /** Begin a note about these. */
      async start(...about: string[]) {
        id = writing.start("note", "contact-1", { about });
        await one.open();
      },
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
      id: () => id,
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
      room: (is: typeof room) => void (room = is),
      /** They signed out in another window. */
      loses: () => loses(),
      line: (is: typeof line) => void (line = is),
      reads: (ms: number) => void (reads = ms),
      breaks: (on: string) => void (breaks = on),
      trips: (times: number) => void (trips = times),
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
      /** The window is gone for good. */
      quit(isCrash: boolean) {
        if (!isCrash) writing.flush();
        all.splice(all.indexOf(one), 1);
        writing.end();
      },
      /** The tab begins anew with what it kept. A crash does not say so before. */
      reload(isCrash = false, on: typeof line = "fine") {
        if (!isCrash) writing.flush();
        const next = page(new Map(kept));
        next.line(on);
        all.splice(all.indexOf(one), 1);
        writing.end();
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
    added: () => added,
    /** Somebody without a page, such as an agent. */
    async other(next: Partial<Note>, isHeard = true) {
      change(next);
      if (!isHeard) return;
      await Promise.all(all.map((one) => one.news()));
    },
    async news() {
      await Promise.all(all.map((one) => one.news()));
    },
    /** Somebody who is in it is erased, and the server says it without their name. */
    async eraseIn(next: Partial<Note>, isHeard = true) {
      change(next);
      sinceErased = note!.version;
      if (isHeard) await Promise.all(all.map((one) => one.news()));
    },
    /** Somebody is erased or goes to the trash, and no page has heard of it. */
    eraseOther: (who: string) => void erased.add(who),
    trashOther: (who: string) => void trashed.add(who),
    /** An erase takes along what the history and the kept replies said of these saves. */
    forget: () => done.forEach((one) => (one.request = "erased")),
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
