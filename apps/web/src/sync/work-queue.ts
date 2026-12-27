import {
  confirm,
  ended,
  enqueue,
  fieldsOf,
  fits,
  giveUp,
  proven,
  proves,
  refuse,
  relied,
  saved,
  savedAt,
  savedLayout,
  without,
} from "./edits";
import { blocksIn, type Arranging } from "./layout";
import { layoutQueue } from "./layout-queue";
import type { Point, Snapshot } from "./live";
import { createQueue, type Queued } from "./queue";
import {
  WORKSPACE,
  type Block,
  type Change,
  type Details,
  type Editable,
  type Problem,
  type Seen,
} from "./types";
import { noWork, type Edit, type Replied, type Undone, type Work } from "./work";

/** What the queues need from the page around them. */
export type Page = {
  /** Nothing once this work was dropped with the access to it. */
  work: () => Work | undefined;
  update: (change: (work: Work) => Work) => void;
  /** The last complete list with the changes since, if there is one. */
  snapshot: () => Snapshot | undefined;
  send: (edit: Edit) => Promise<Change | Problem>;
  arrange: (arranging: Arranging) => Promise<Change | Problem>;
  /** Read a complete list and take it in, if the instance answers. */
  reread: () => Promise<unknown>;
};

/** What one person changes in one workspace: its blocks and its name, and their own layout. */
export function workQueue({ work, update, snapshot, send, arrange, reread }: Page) {
  const known = () => work() ?? noWork;
  const find = ({ block_id }: Edit) => {
    const list = snapshot();
    return list && savedAt(list, known(), block_id);
  };
  /** Why an edit that no longer fits is refused. The instance says the same. */
  const changed = ({ block_id }: Edit): Problem =>
    block_id === WORKSPACE ? "name_changed" : "block_changed";
  /** Says whether a list arrived. Without one, what is on screen may be long gone. */
  async function read() {
    const { lists } = known();
    await reread();
    return known().lists > lists;
  }
  /**
   * An answer that arrives after the instance was restored may be about what is gone. The
   * same operation then finds out whether it is still there.
   */
  const isOld = (history: number | undefined) =>
    work() !== undefined && work()?.history !== history;
  /** Add, share or remove a block. It is not queued, so whoever asked waits for the answer. */
  async function ask(
    id: string,
    seen: Point[],
    request: (seen: Point[]) => Promise<Change | Problem>,
    was: "added" | "shared" = "added",
  ): Promise<Change | Problem> {
    const history = work()?.history;
    // Trying again repeats the operation, and there may have been a restore in between.
    const now = known().asked[id] ?? seen;
    update((all) => ({ ...all, asked: { ...all.asked, [id]: now } }));
    let outcome = await request(now);
    if (isOld(history)) {
      outcome = await ask(id, seen, request, was);
      // Checked before anything else, so it does not say what became of the change.
      if (outcome === "unauthorized" || outcome === "forbidden") outcome = "unknown";
    }
    if (outcome !== "unknown") update((all) => ({ ...all, asked: without(all.asked, [id]) }));
    if (typeof outcome !== "string") heard(outcome, now, was);
    return outcome;
  }
  /** Ask for a queued change and take in the reply. Says why, unless it is saved. */
  async function settle({ seen }: { seen: Point[] }, request: () => Promise<Change | Problem>) {
    const history = work()?.history;
    const outcome = await request();
    if (isOld(history)) return "again" as const;
    if (typeof outcome === "string") return outcome;
    heard(outcome, seen);
    return undefined;
  }
  /** The version that an edit is made from now. */
  const at = ({ version }: Editable) => ({ version, seen: relied(known()) });
  const queue = createQueue<Edit, Problem>({
    all: () => known().edits,
    update: (change) => update((all) => ({ ...all, edits: change(all.edits) })),
    record: (edit) => edit.block_id,
    ready(edit) {
      if (!snapshot()) return edit;
      const block = find(edit);
      if (!block) return "block_unavailable";
      // The edits before this one changed the block too. Compare with what they left
      // and not with the version they started from, but never pass over anyone else.
      return fits(edit, block) ? { ...edit, ...at(block) } : changed(edit);
    },
    send: (edit) => settle(edit, () => send(edit)),
    reread: read,
    async reconsider(edit, problem) {
      if (problem === "block_unavailable") gone(edit.block_id);
      if (problem !== changed(edit)) return problem;
      await read();
      if (!snapshot()) return problem;
      // That list is from another history, and there this edit is up to the person.
      if (known().edits.find((e) => e.id === edit.id)?.lost) return "restored";
      const block = find(edit);
      if (!block) return "block_unavailable";
      // What was in the way may be their own earlier edit, or not be there any more.
      const again = block.version !== edit.version && fits(edit, block);
      return again ? { ...edit, ...at(block) } : problem;
    },
    verdict(edit) {
      if (!snapshot() || edit.lost) return undefined;
      const block = find(edit);
      if (!block) return "block_unavailable";
      return proves(block, edit) ? "saved" : undefined;
    },
    refuse(edits, id, problem) {
      const next = refuse(edits, id, problem);
      const refused = next.find((e) => e.id === id && e.state === "refused");
      const block = problem === "restored" && refused && find(refused);
      // The instance may be back where this is so already. Then there is nothing to offer.
      const isSo = block && fieldsOf(refused).every((f) => block[f] === refused.set[f]);
      return isSo ? next.filter((e) => e !== refused) : next;
    },
    giveUp,
  });
  const layouts = layoutQueue({
    rail: () => known().rail,
    update: (change) => update((all) => ({ ...all, rail: change(all.rail) })),
    saved() {
      const list = snapshot();
      if (!list) return undefined;
      const { confirmed } = known();
      const layout = savedLayout(list, known());
      const blocks = saved(list, known());
      const here = new Set([...blocks.map((b) => b.block_id), ...Object.keys(confirmed)]);
      const whole =
        layout.version <= list.position ||
        [...blocksIn(layout.entries), ...layout.off].every((id) => here.has(id));
      return { layout, blocks, whole, seen: relied(known()) };
    },
    send: (arranging) => settle(arranging, () => arrange(arranging)),
    reread: read,
  });
  function look() {
    queue.look();
    layouts.look();
  }
  /** Take in a change that is in the snapshot now. */
  function applied(change: Change) {
    update((all) => confirm(all, change, snapshot()?.position ?? 0));
    look();
  }
  /**
   * Take in the reply to an operation that was asked for with `asked`. The page relies on
   * it from here on, even if its list is past that position. That may be in another
   * history, where it never happened. Until a list or the changes tell of it too, the page
   * remembers what it was, so that it can ask about it again. That is an edit, an act on
   * their rail or, with `was`, a block that they added, shared or removed. The reply to an edit that
   * the page has stopped asking about looks just like one to an addition.
   */
  function heard(change: Change, asked: Point[] = [], was?: "added" | "shared") {
    update((all) => {
      const { operation_id: id, mark: by } = change;
      const next = proven(all, asked, change, true);
      const edit = all.edits.find((e) => e.id === id);
      const arranging = all.rail.acts.find((a) => a.id === id);
      const list = snapshot();
      const told = edit
        ? { edit }
        : arranging
          ? { arranging }
          : was && "removed" in change
            ? {
                ...{ block_id: change.removed, was: "removed" as const },
                name: list && saved(list, all).find((b) => b.block_id === change.removed)?.name,
              }
            : was && "block" in change
              ? { block_id: change.block.block_id, name: change.block.name, was }
              : undefined;
      if (!told || ("name" in told && !told.name)) return next;
      return { ...next, replied: [...next.replied, { by, ...told } as Replied] };
    });
    applied(change);
  }
  /**
   * The instance said that there is no such block any more. That names no change, so a
   * restored instance may have the block again and nothing here would tell. A new list does.
   */
  function gone(id: string) {
    update((all) =>
      all.confirmed[id] === null
        ? all
        : {
            ...all,
            confirmed: { ...all.confirmed, [id]: null },
            missing: [...all.missing, id],
          },
    );
    look();
    // Without it the page goes on from where it is, and asks for the changes as always.
    void reread().catch(() => undefined);
  }
  return {
    ask,
    heard,
    applied,
    gone,
    /**
     * Call before asking what is saved, and `answered` once a list or changes arrived.
     * The answer is in one history with everything named in `seen`, and stands for all of
     * it up to there, see `proven`.
     *
     * Or the instance has another history, as after a restored backup. Then nothing the
     * page was told holds, and the new list is on screen by now. The instance decides
     * about what is on its way, and the person about what was not sent.
     */
    asking() {
      const { missing } = known();
      const seen = relied(known());
      function answered(answer: Point & { restored?: boolean; blocks?: Block[] }) {
        const { restored = false, blocks = [] } = answer;
        const count = answer.blocks ? 1 : 0;
        const { position, mark } = answer;
        const there = (id: string) => blocks.some((b) => b.block_id === id);
        if (!restored)
          return update((all) => {
            const proved = proven(all, seen, answer);
            const next = count ? { ...proved, lists: proved.lists + count } : proved;
            // Missing before this page asked, and there all the same.
            const back = all.missing.filter((id) => missing.includes(id) && there(id));
            if (!back.length) return next;
            const still = all.missing.filter((id) => !back.includes(id));
            return { ...next, missing: still, confirmed: without(all.confirmed, back) };
          });
        update((all) => {
          const { edits, rail, history, replied, undone, asked, lists, seen: until } = all;
          const lose = <E extends Queued & { seen: Point[] }>(all: E[]) =>
            all.map((e) =>
              e.state === "refused" ? e : { ...e, lost: true, seen: ended(e.seen, until) },
            );
          // Finished before the others were sent. Only the instance knows whether it still is.
          const reopen = <E extends Queued & { seen: Point[] }>(e: E): E => ({
            ...e,
            ...{ state: "waiting", retried: true, slow: false, lost: true },
            seen: ended(e.seen, until),
          });
          return {
            ...all,
            ...{
              confirmed: {},
              missing: [],
              layout: undefined,
              named: undefined,
              seen: [{ position, mark }],
            },
            ...{ history: history + 1, restored: true, replied: [], lists: lists + count },
            asked: Object.fromEntries(
              Object.entries(asked).map(([id, seen]) => [id, ended(seen, until)]),
            ),
            edits: [
              ...replied.flatMap((r) => ("edit" in r ? [reopen(r.edit)] : [])),
              ...lose(edits),
            ],
            rail: {
              ...rail,
              acts: [
                ...replied.flatMap((r) => ("arranging" in r ? [reopen(r.arranging)] : [])),
                ...lose(rail.acts),
              ],
            },
            undone: [
              ...undone,
              ...replied.flatMap((r): Undone[] => {
                if (!("was" in r)) return [];
                const { block_id, name, was } = r;
                const block = blocks.find((b) => b.block_id === block_id);
                if (was === "removed") return block ? [{ block_id, name, was }] : [];
                // One from after the copy that they shared is not there at all.
                if (!block) return [{ block_id, name, was: "added" as const }];
                return was === "shared" && block.personal ? [{ block_id, name, was }] : [];
              }),
            ],
          };
        });
        queue.askAgain();
        layouts.askAgain();
        look();
      }
      return { seen, answered };
    },
    /** Which history the page is in, or nothing once its work was dropped. */
    history: () => work()?.history,
    /** The person read that the instance was restored. */
    noted: () => update((all) => ({ ...all, restored: false, undone: [] })),
    /** Settle what the snapshot now on screen decides. */
    look,
    /** This person's own rail. */
    layouts,
    /** Change some fields of a block, or the name of the workspace. Returns the name of the edit. */
    edit: (before: Editable, set: Partial<Details>, saw: Seen, replaces?: string) => {
      const id = crypto.randomUUID();
      const { block_id, version } = before;
      const seen = relied(known());
      const edit: Edit = { id, block_id, before, version, seen, set, saw, state: "waiting" };
      queue.add(edit, (edits) => enqueue(edits, edit, replaces));
      return id;
    },
    retry: queue.retry,
    /** Repeat everything whose outcome is unknown. Each is saved once at most. */
    askAgain() {
      queue.askAgain();
      layouts.askAgain();
    },
    discard: queue.discard,
    /** The person removed the block, and with it whatever they still wanted for it. */
    removed: (id: string) =>
      update((all) => ({ ...all, edits: all.edits.filter((e) => e.block_id !== id) })),
  };
}
