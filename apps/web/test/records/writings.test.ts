import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { rules } from "../../src/features/native-blocks/notes/rules";
import {
  beginLeaving,
  countWritings,
  endLeaving,
  forgetLeft,
  forgetWritings,
  leftOf,
  readLeft,
  settleLeaving,
  stripLeft,
  writingsOf,
} from "../../src/sync/records/writings";
import type { KeptWriting, KeptWritings } from "../../src/sync/records/written";

const nora = { instance_id: "one", account_id: "nora" };
const felix = { instance_id: "one", account_id: "felix" };
const text = (id: string, mine: string, more: Partial<KeptWriting> = {}): KeptWriting => ({
  ...{ kind: "note", id, version: 3, own: { text: { base: "was", saved: "was", mine } } },
  ...more,
});

/** The windows of one browser that are open. */
const open = new Set<string>();
const stops: (() => void)[] = [];
const waiting = new Map<string, (() => void)[]>();
let count = 0;
/** One window. What it is asked to go on with comes out in `took`, unless it is busy. */
function browserWindow(who = nora, membership_id = "first", workspace_id = "north") {
  const own = `page-${String(count++)}`;
  open.add(own);
  const kept: KeptWritings = writingsOf({ actor: who, workspace_id, membership_id } as never, {
    own,
    whenGone(page, call) {
      if (open.has(page)) waiting.set(page, [...(waiting.get(page) ?? []), call]);
      else call();
    },
  });
  const window = {
    ...{ kept, took: [] as KeptWriting[], lost: [] as (string | undefined)[], isBusy: false },
    close() {
      stop();
      open.delete(own);
      const those = waiting.get(own) ?? [];
      waiting.delete(own);
      those.forEach((call) => call());
    },
  };
  const stop = kept.watch({
    take(one, moved) {
      if (window.isBusy) return false;
      moved();
      window.took.push(one);
      kept.set(one);
      return true;
    },
    lost: (id) => window.lost.push(id),
  });
  stops.push(stop);
  return window;
}
/** What the browser tells the other windows. */
const tell = (key: string | null, newValue: string | null = null) =>
  window.dispatchEvent(new StorageEvent("storage", { key, newValue, storageArea: localStorage }));
const words = ({ took }: { took: KeptWriting[] }) => took.map(({ own }) => own.text!.mine);
/** All of both stores. "[[],[]]" without anything. */
const everything = () =>
  JSON.stringify([localStorage, sessionStorage].map((store) => Object.entries(store)));

beforeEach(() => void vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] }));
afterEach(() => {
  vi.useRealTimers();
  stops.splice(0).forEach((stop) => stop());
  open.clear();
  waiting.clear();
  localStorage.clear();
  sessionStorage.clear();
});

it("gives back what waited, after the browser was closed, and keeps it until it is saved", () => {
  const long = "a long line of words ".repeat(20);
  const sent = {
    operation: "op",
    version: 3,
    fields: { text: { saw: "was", want: long, base: long } },
  };
  const first = browserWindow();
  first.kept.set(text("n", long, { sent }));
  expect(everything().split("a long line").length - 1).toBe(20);
  first.close();
  const next = browserWindow();
  expect(next.took).toEqual([text("n", long, { sent })]);
  expect(countWritings(nora)).toBe(1);
  next.kept.delete("n");
  expect([countWritings(nora), everything()]).toEqual([0, "[[],[]]"]);
});

it("leaves alone what another window writes, and goes on with it once when that one is closed", () => {
  const [one, two] = [browserWindow(), browserWindow()];
  one.kept.set(text("n", "from one"));
  two.kept.set(text("n", "from two"));
  const key = Object.keys(localStorage)[0]!;
  tell(key, "{}");
  const three = browserWindow();
  expect([one, two, three].map(words)).toEqual([[], [], []]);
  expect(countWritings(nora)).toBe(1);
  one.close();
  expect([two, three].flatMap(words)).toEqual(["from one"]);
});

it("offers a text again once the window has no words of its own in that note", () => {
  const [one, two] = [browserWindow(), browserWindow()];
  one.kept.set(text("n", "from one"));
  two.kept.set(text("n", "from two"));
  two.isBusy = true;
  one.close();
  tell(Object.keys(localStorage)[0]!, "{}");
  expect(words(two)).toEqual([]);
  expect(everything()).toContain("from one");
  two.isBusy = false;
  two.kept.delete("n");
  expect(words(two)).toEqual(["from one"]);
});

it("does not go on with a text that another window took over or that its person gave up", () => {
  const one = browserWindow();
  one.kept.set(text("n", "from one"));
  for (const key of Object.keys(localStorage)) localStorage.removeItem(key);
  expect(one.kept.set(text("n", "from one, later"))).toBe("lost");
  expect(everything()).toBe("[[],[]]");
  one.kept.set(text("m", "another"));
  const key = Object.keys(localStorage)[0]!;
  localStorage.removeItem(key);
  tell(key);
  expect(one.lost).toEqual(["m"]);
});

it("shows nothing of it to anybody else, not even that there is something", () => {
  const first = browserWindow();
  first.kept.set(text("n", "secret of Nora"));
  first.kept.set(text("d", "her draft", { isDraft: true }));
  first.kept.restDraft("d");
  first.close();
  const other = browserWindow(felix);
  expect([other.took, other.kept.takeDraft("note"), countWritings(felix)]).toEqual([
    [],
    undefined,
    0,
  ]);
  expect(leftOf(felix, [])).toBe("");
  stripLeft(felix, [], rules);
  forgetWritings(felix);
  expect(countWritings(nora)).toBe(2);
});

it("removes what belongs to whoever signs out, in every window, and nothing of anybody else", () => {
  const [one, two, other] = [browserWindow(), browserWindow(), browserWindow(felix)];
  one.kept.set(text("n", "of Nora"));
  browserWindow(nora, "second", "south").kept.set(text("s", "of Nora in South"));
  other.kept.set(text("f", "of Felix"));
  forgetWritings(nora);
  expect([countWritings(nora), countWritings(felix)]).toEqual([0, 1]);
  expect(everything()).not.toContain("Nora");
  // The other window of Nora has something in memory only.
  tell("snowblocks:signed-out:one:nora", "now");
  expect([two.lost, other.lost]).toEqual([[undefined], []]);
});

it("removes it when only the answer to the sign-out was lost, and never by a session that ended", () => {
  const begin = () => {
    localStorage.clear();
    for (const who of [nora, felix]) browserWindow(who).kept.set(text("n", "mine"));
  };
  const left = () => [countWritings(nora), countWritings(felix)];
  // Nobody asked for it: it ran out, or it was ended elsewhere.
  begin();
  settleLeaving("one", undefined);
  expect(left()).toEqual([1, 1]);
  beginLeaving(nora);
  // She is still there, so it did not happen.
  settleLeaving("one", "nora");
  settleLeaving("one", undefined);
  expect(left()).toEqual([1, 1]);
  beginLeaving(nora);
  endLeaving(nora);
  settleLeaving("one", undefined);
  expect(left()).toEqual([1, 1]);
  beginLeaving(nora);
  settleLeaving("two", undefined);
  settleLeaving("one", "felix");
  expect(left()).toEqual([0, 1]);
  // What she wanted long ago says nothing about now.
  begin();
  beginLeaving(nora);
  const now = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 2 * 60 * 60 * 1000);
  settleLeaving("one", undefined);
  now.mockRestore();
  expect(left()).toEqual([1, 1]);
});

it("keeps what somebody typed after nobody confirmed that they logged out", () => {
  const one = browserWindow();
  one.kept.set(text("n", "told that it goes"));
  beginLeaving(nora);
  // It is written down once more on the way out, and says the same.
  one.kept.set(text("n", "told that it goes", { sent: { operation: "op", fields: {} } }));
  settleLeaving("one", undefined);
  expect(countWritings(nora)).toBe(0);
  const next = browserWindow();
  next.kept.set(text("n", "before"));
  beginLeaving(nora);
  next.kept.set(text("n", "before and after"));
  settleLeaving("one", undefined);
  expect(countWritings(nora)).toBe(1);
});

it("shows a Viewer what they typed in a window that they cannot open any more", () => {
  const one = browserWindow();
  one.kept.set(text("n", "in a note"));
  one.kept.set(text("d", "a draft", { isDraft: true }));
  expect(leftOf(nora, ["first"])).toBe("");
  const keys = leftOf(nora, ["first"], ["first"]).split(" ");
  expect(keys.map((key) => readLeft(key, rules)?.texts.text)).toEqual(["a draft"]);
});

const leftIn = (memberships: string[]) => leftOf(nora, memberships).split(" ").filter(Boolean);
it("keeps what somebody wrote where they have no access any more, until they are done with it", () => {
  const first = browserWindow();
  first.kept.set(text("n", "in North", { sent: { operation: "op", fields: {} } }));
  first.kept.set(text("d", "a draft", { isDraft: true }));
  first.close();
  // They were removed and are in the workspace again, with another membership.
  const again = browserWindow(nora, "later");
  expect([again.took, again.kept.takeDraft("note")]).toEqual([[], undefined]);
  for (let reload = 0; reload < 2; reload++) {
    stripLeft(nora, ["later"], rules);
    expect(leftIn(["later"]).map((key) => readLeft(key, rules)?.texts.text)).toEqual([
      "in North",
      "a draft",
    ]);
    expect(everything()).not.toMatch(/was|op/);
  }
  forgetLeft(leftIn(["later"])[0]!);
  expect(leftIn(["later"])).toHaveLength(1);
});

it("keeps nothing there that a colleague wrote", () => {
  const first = browserWindow();
  const own = {
    title: { base: "Call", saved: "Call", mine: "Call with Ada" },
    text: { base: "secret", saved: "secret", mine: "secret" },
  };
  first.kept.set(text("n", "", { own }));
  const mixed = {
    text: { base: "theirs\n\nlast", saved: "theirs\n\nlast", mine: "theirs\n\nmine\n\nlast" },
  };
  first.kept.set(text("m", "", { own: mixed }));
  first.close();
  stripLeft(nora, ["later"], rules);
  const all = leftIn(["later"]).map((key) => readLeft(key, rules)?.texts);
  expect(all).toEqual([{ title: "Call with Ada" }, { text: "mine" }]);
  expect(everything()).not.toMatch(/secret|theirs|last/);
});

it("has a draft for the next window that opens, and one for each that is open", () => {
  const [one, two] = [browserWindow(), browserWindow()];
  expect(one.kept.takeDraft("note")).toBeUndefined();
  one.kept.set(text("d", "a draft", { isDraft: true }));
  // It is still open there.
  expect(two.kept.takeDraft("note")).toBeUndefined();
  one.kept.restDraft("d");
  expect(two.kept.takeDraft("note")).toMatchObject({ id: "d", isDraft: true });
  expect(one.kept.takeDraft("note")).toBeUndefined();
  // That window went without closing it.
  two.close();
  const three = browserWindow();
  expect([three.took, three.kept.takeDraft("note")?.id]).toEqual([[], "d"]);
});

it("finds once what an earlier version of the page kept in its tab", () => {
  sessionStorage.setItem(
    "snowblocks:writing:one:nora:north:first:n",
    JSON.stringify(text("n", "from before")),
  );
  expect([words(browserWindow()), words(browserWindow())]).toEqual([["from before"], []]);
  expect(sessionStorage).toHaveLength(0);
});

it("says so when the browser has no room", () => {
  const one = browserWindow();
  one.kept.set(text("n", "fits"));
  const store = window.localStorage;
  const full = vi.spyOn(window, "localStorage", "get").mockReturnValue({
    ...{
      getItem: (key: string) => store.getItem(key),
      length: 0,
      clear: () => {},
      key: () => null,
    },
    removeItem: (key: string) => store.removeItem(key),
    setItem() {
      throw new DOMException("full", "QuotaExceededError");
    },
  });
  expect(one.kept.set(text("n", "fits no more"))).toBe("here");
  full.mockRestore();
  expect(one.kept.set(text("n", "fits again"))).toBe("kept");
});
