import limit from "@catalog/file-limit.json";
import type { TransferProblem, Transfers } from "@/sync/transfers/types";
import { createTold } from "./told";
import type { Added, Adding, FieldProblem, Named } from "./types";

/** So many files go up at a time. The others wait, and one that fails holds up none of them. */
const AT_ONCE = 3;
/** Where no list ever shows the new record, nothing has to wait for one any longer. */
const SHOWN = 60_000;

/** A file that somebody chose, from then until its record is there. */
export type Upload = {
  /** The ID that its record gets. */
  id: string;
  kind: string;
  name: string;
  size: number;
  /** The record that it is put on. */
  about: Named;
  /** Nobody answered an `unknown` one, so it can be saved. It is asked again with the very same. */
  state: "waiting" | "sending" | "saving" | "unknown" | "failed" | "saved";
  /** So many bytes are on their way or there. */
  sent: number;
  /** Why there is no such file: its content did not get there, or the save was refused. */
  problem?: { of: "content"; is: TransferProblem } | ({ of: "record" } & FieldProblem);
  /** It failed while nobody looked at the record that it was for. */
  isUnseen?: boolean;
  /** They stopped it while it was being saved. It goes once the server said whether it is there. */
  isStopped?: boolean;
};
type One = {
  content: Blob;
  /** The content that is on the server and waits for its record. */
  upload?: string | undefined;
  /** The save, until its answer is known. */
  operation?: string | undefined;
  stop?: AbortController;
};

/** How long the name of a file can be. */
const LONGEST = 255;
/** A name is one line, and keeps its ending, because that says what it is. */
function nameOf(text: string) {
  const name = text.replace(/[\s\p{Cc}]+/gu, " ").trim() || "No name";
  const letters = Array.from(name);
  if (letters.length <= LONGEST) return name;
  const [ending = ""] = /\.[^.]{1,20}$/u.exec(name) ?? [];
  return letters.slice(0, LONGEST - Array.from(ending).length).join("") + ending;
}

/**
 * Puts files on records. The content goes up first, and then a save adds the record. All of it goes
 * on while somebody looks at something else, and what fails stays until they decide about it.
 */
export function createUploads({
  transfers,
  add,
  remove,
  counted,
}: {
  transfers: Pick<Transfers, "send">;
  add: (operation: string, record: Adding) => Promise<Added | undefined>;
  /** Somebody stopped one that was there already. */
  remove: (record: Named) => void;
  /** Another number of them is not known to be saved. */
  counted: () => void;
}) {
  const told = createTold();
  let all: Upload[] = [];
  const about = new Map<string, One>();
  /** How many places show those of a record. */
  const shown = new Map<string, number>();
  /** Those of a record, as the same list while they are the same. */
  const lists = new Map<string, Upload[]>();
  let isOver = false;
  /** How often the server said something. */
  let times = 0;

  function put(next: Upload[]) {
    const count = unsaved();
    all = next;
    lists.clear();
    told.tell("uploads");
    if (unsaved() !== count) counted();
  }
  const unsaved = () => all.filter(({ state }) => state !== "saved").length;
  const set = (id: string, { problem, ...change }: Partial<Upload>) =>
    put(
      all.map((one) => {
        if (one.id !== id) return one;
        const { problem: _was, isUnseen: _seen, ...same } = one;
        return { ...same, ...change, ...(problem && { problem }) };
      }),
    );
  const now = (id: string) => all.find((one) => one.id === id);

  function fail(id: string, problem: NonNullable<Upload["problem"]>) {
    const isUnseen = !shown.get(now(id)!.about.id);
    set(id, { state: "failed", sent: 0, problem, ...(isUnseen && { isUnseen }) });
  }
  /** Begin with those that waited longest, as far as there is room. */
  function goOn() {
    const isBusy = ({ state }: Upload) => state === "sending" || state === "saving";
    const room = AT_ONCE - all.filter(isBusy).length;
    const next = all.filter(({ state }) => state === "waiting").slice(0, Math.max(0, room));
    for (const { id } of next) void run(id);
  }
  async function run(id: string) {
    const one = about.get(id)!;
    if (!one.upload) {
      one.stop = new AbortController();
      set(id, { state: "sending", sent: 0 });
      const answer = await transfers.send(one.content, {
        signal: one.stop.signal,
        sent: (sent) => now(id)?.state === "sending" && set(id, { sent }),
      });
      if (isOver) return;
      // They stopped it. Content that no record names goes by itself.
      if (!now(id)) return goOn();
      if ("problem" in answer) {
        fail(id, { of: "content", is: answer.problem });
        return goOn();
      }
      one.upload = answer.upload;
    }
    await save(id);
    goOn();
  }
  async function save(id: string): Promise<void> {
    const [one, { kind, name, about: on }] = [about.get(id)!, now(id)!];
    one.operation ??= crypto.randomUUID();
    set(id, { state: "saving" });
    const record = { kind, id, add: { name, about: [on] }, upload: one.upload! };
    const before = times;
    const answer = await add(one.operation, record);
    if (isOver) return;
    if (!answer) {
      set(id, { state: "unknown" });
      // The server said something in the meantime, and may say nothing more for long.
      return times === before ? undefined : save(id);
    }
    const isStopped = !!now(id)?.isStopped;
    if ("also" in answer) {
      about.delete(id);
      if (isStopped) {
        forget(id);
        return remove({ kind, id });
      }
      set(id, { state: "saved" });
      setTimeout(() => put(all.filter((other) => other.id !== id)), SHOWN);
      return;
    }
    if (isStopped) return forget(id);
    const [{ reason, field } = { reason: answer.problem }] = answer.problems;
    one.operation = undefined;
    // It waited for too long, or the database went back to a copy without it.
    if (reason === "missing" && !field) one.upload = undefined;
    fail(id, { of: "record", problem: reason, ...(field && { field }) });
  }
  function forget(id: string) {
    about.delete(id);
    put(all.filter((one) => one.id !== id));
  }
  function listed(key: string, which: (one: Upload) => boolean): Upload[] {
    const known = lists.get(key);
    if (known) return known;
    const list = all.filter(which);
    lists.set(key, list);
    return list;
  }
  const unseen = () => listed("unseen", ({ isUnseen }) => !!isUnseen);
  function seen(on: string) {
    if (unseen().some((one) => one.about.id === on))
      put(all.map((one) => (one.about.id === on ? { ...one, isUnseen: false } : one)));
  }

  return {
    /**
     * Put files on a record. Each becomes one of this kind, with a save of its own. `folders` are
     * the names of those that somebody gave with them, which cannot be added.
     */
    start(kind: string, files: File[], on: Named, folders: string[] = []) {
      const chosen = files.map((content): Upload => {
        const id = crypto.randomUUID();
        about.set(id, { content });
        const name = nameOf(content.name);
        const upload = { id, kind, name, size: content.size, about: on, sent: 0 };
        if (content.size <= limit) return { ...upload, state: "waiting" };
        return { ...upload, state: "failed", problem: { of: "content", is: "too_large" } };
      });
      const refused = folders.map((name): Upload => ({
        ...{ id: crypto.randomUUID(), kind, name: nameOf(name), size: 0, about: on, sent: 0 },
        ...{ state: "failed", problem: { of: "content", is: "folder" } },
      }));
      // The last one is the newest, as in the list that they go to.
      put([...all, ...chosen, ...refused]);
      goOn();
    },
    /** Try one again that failed. */
    again(id: string) {
      if (now(id)?.state !== "failed") return;
      set(id, { state: "waiting" });
      goOn();
    },
    /** They read why, and do without it. */
    drop(id: string) {
      if (now(id)?.state === "failed") forget(id);
    },
    /**
     * They do not want it there after all. Nothing of it stays on the record, also if the server
     * took it already.
     */
    stop(id: string) {
      const upload = now(id);
      if (!upload || upload.state === "failed") return;
      const { kind, state } = upload;
      // Nobody can take a save back before its answer.
      if (state === "saving" || state === "unknown") return set(id, { isStopped: true });
      about.get(id)?.stop?.abort();
      forget(id);
      if (state === "saved") remove({ kind, id });
      goOn();
    },
    /** Those that are put on this record, the oldest first. */
    of: (on: string) => listed(on, (one) => one.about.id === on),
    /** Lists have the records with these IDs, or this person removed them again. */
    arrived(ids: string[]) {
      const isLeft = ({ id, state }: Upload) => state !== "saved" || !ids.includes(id);
      if (!all.every(isLeft)) put(all.filter(isLeft));
    },
    /** Those that failed where nobody saw it, as the same list while they are the same. */
    unseen,
    /** They know of those on this record. */
    seen,
    /** Somebody looks at those of a record until the answer is called. */
    show(on: string) {
      shown.set(on, (shown.get(on) ?? 0) + 1);
      seen(on);
      return () => void shown.set(on, shown.get(on)! - 1);
    },
    watch: (changed: () => void) => told.watch("uploads", changed),
    unsaved,
    /** The server answers again. */
    askAgain() {
      times++;
      for (const { id, state } of all) if (state === "unknown") void save(id).then(goOn);
    },
    /** The access of this person is over, so nothing more is sent. */
    end() {
      isOver = true;
      for (const { stop } of about.values()) stop?.abort();
      about.clear();
      put([]);
    },
  };
}
export type Uploads = ReturnType<typeof createUploads>;
