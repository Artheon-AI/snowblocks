import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { writingsOf } from "../../src/sync/records/writings";
import { chances } from "../native-blocks/notes/generated";
import { settled, wait } from "./page";
import { writers } from "./writers";

beforeEach(() => void vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] }));
afterEach(() => {
  vi.useRealTimers();
  localStorage.clear();
});

const nora = {
  ...{ actor: { instance_id: "one", account_id: "nora" }, workspace_id: "north" },
  membership_id: "first",
};

/** One browser with its real store, and a server with one note. */
function browser(s: ReturnType<typeof writers>) {
  let count = 0;
  const open = new Set<string>();
  const waiting: { page: string; call: () => void }[] = [];
  return {
    /** What the browser tells every window that was open when another one wrote something down. */
    tell() {
      const key = Object.keys(localStorage)[0];
      if (!key) return;
      const news = { key, newValue: "something", storageArea: localStorage };
      window.dispatchEvent(new StorageEvent("storage", news));
    },
    async open() {
      const own = `page-${String(count++)}`;
      open.add(own);
      const kept = writingsOf(nora as never, {
        own,
        whenGone(page, call) {
          if (open.has(page)) waiting.push({ page, call });
          else call();
        },
      });
      const p = s.page(undefined, kept);
      p.writing.load();
      await p.open();
      return {
        ...{ p, own },
        /** The browser gives its lock to the others, in the order in which they asked. */
        quit(isCrash: boolean) {
          p.quit(isCrash);
          open.delete(own);
          for (const one of waiting.splice(0))
            if (open.has(one.page)) waiting.push(one);
            else one.call();
        },
      };
    },
  };
}

/**
 * Two windows of one person in one note, which close, crash and start again while the connection comes
 * and goes. Now and then the whole browser goes.
 */
async function hour(seed: number) {
  const chance = chances(seed);
  const pick = <One>(all: One[]) => all[Math.floor(chance() * all.length)]!;
  const s = writers("Call", "one\n\ntwo\n\nthree");
  const all = browser(s);
  const windows = [await all.open(), await all.open()];
  const words: string[] = [];
  for (let step = 0; step < 60; step++) {
    const at = chance() < 0.5 ? 0 : 1;
    const { p, own } = windows[at]!;
    const how = chance();
    if (how < 0.6) {
      const word = `w${String(step)}`;
      words.push(word);
      // Each window goes on with lines of its own, so nobody is asked anything.
      const mark = `${own}:`;
      const last = p
        .sees()
        .split("\n\n")
        .findLast((line) => line.startsWith(mark));
      p.type((text) =>
        last && chance() < 0.6
          ? text.replace(last, `${last} ${word}`)
          : `${text}\n\n${mark} ${word}`,
      );
    } else if (how < 0.78) p.line(pick(["loses the request", "loses the answer", "waits"]));
    else if (how < 0.88) await p.answers();
    else if (how < 0.97) {
      windows[at]!.quit(chance() < 0.5);
      windows[at] = await all.open();
    } else {
      for (const one of windows) one.quit(chance() < 0.5);
      windows.splice(0, 2, await all.open(), await all.open());
    }
    all.tell();
    await wait(pick([50, 700, 2_500]));
    if (chance() < 0.4) await s.news();
  }
  for (let round = 0; round < 8; round++) {
    for (const { p } of windows) await p.answers();
    all.tell();
    await wait(10_000);
    await s.news();
  }
  const text = s.note()!.text;
  const there = text.split(/\s+/).filter((word) => /^w\d/.test(word));
  const about = `seed ${String(seed)}\n${text}\n${JSON.stringify(localStorage)}`;
  expect(there.toSorted(), about).toEqual(words.toSorted());
  for (const { p } of windows) expect([p.sees(), p.questions()], about).toEqual([text, []]);
  expect(localStorage, about).toHaveLength(0);
  for (const one of windows) one.quit(false);
  await settled();
}
test("two windows that close, crash and come back lose no word and save none twice", async () => {
  for (let seed = 0; seed < 100; seed++) await hour(seed);
});
