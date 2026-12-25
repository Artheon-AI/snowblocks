import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

import type { BrowserContext, Page } from "playwright";

import type { Block } from "./blocks.mts";

/** What `sync/kept.ts` writes, as found in the browser's own store. */
export type Raw = {
  format: number;
  used_at: number;
  membership_id: string;
  permit: string;
  text?: string;
  sum?: number;
};
export type List = {
  position: number;
  mark: string;
  role: string;
  membership_id: string;
  workspace: { name: string; version: number };
  blocks: Block[];
  layout: { version: number; entries: object[]; off: string[]; changed: object };
};
export type Found = { key: [string, string, string]; raw: Raw; list: List | undefined };

/** A page of this origin without the app, to look at what the app left there. */
export async function deviceOf(context: BrowserContext, origin: string) {
  const page = await context.newPage();
  await page.route(origin + "/device", (route) =>
    route.fulfill({ contentType: "text/html", body: "<title>Device</title>" }),
  );
  await page.goto(origin + "/device");
  /** Run something on the app's records. Without `work`, only read them. */
  const records = (work?: { put: [string[], unknown][] } | { clear: true }) =>
    page.evaluate(async (work) => {
      const wanted = (await indexedDB.databases()).filter((d) => d.name === "snowblocks");
      if (!wanted.length && !work) return [];
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open("snowblocks");
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error!);
      });
      try {
        if (!db.objectStoreNames.contains("workspaces")) return [];
        return await new Promise<{ key: unknown; raw: unknown }[]>((resolve, reject) => {
          const change = db.transaction("workspaces", "readwrite");
          const store = change.objectStore("workspaces");
          if (work && "clear" in work) store.clear();
          for (const [key, value] of work && "put" in work ? work.put : []) store.put(value, key);
          const keys = store.getAllKeys();
          const values = store.getAll();
          change.oncomplete = () =>
            resolve(keys.result.map((key, i) => ({ key, raw: values.result[i] as unknown })));
          change.onabort = () => reject(change.error!);
        });
      } finally {
        db.close();
      }
    }, work);
  async function found(): Promise<Found[]> {
    return ((await records()) as { key: Found["key"]; raw: Raw }[]).map(({ key, raw }) => ({
      ...{ key, raw },
      list: typeof raw?.text === "string" ? (JSON.parse(raw.text) as List) : undefined,
    }));
  }
  return {
    page,
    found,
    put: (key: string[], value: unknown) => records({ put: [[key, value]] }),
    clear: () => records({ clear: true }),
    /** Wait until a workspace is kept at this position. */
    async kept(workspace: string, position: number, within = 4000) {
      for (let waited = 0; ; waited += 50) {
        const one = (await found()).find(({ key }) => key[2] === workspace);
        if (one?.list?.position === position) {
          const { raw, list } = one;
          // This and nothing else, in every journey.
          for (const [what, fields] of [
            [raw, "format membership_id permit sum text used_at"],
            [list, "blocks layout mark membership_id position role workspace"],
            [list.layout, "changed entries off version"],
          ] as const)
            assert.equal(Object.keys(what).toSorted().join(" "), fields);
          return { ...one, list };
        }
        assert(
          waited < within,
          `Not kept at ${String(position)} but ${String(one?.list?.position)}`,
        );
        await delay(50);
      }
    },
    /** Everything this origin keeps in this browser, apart from what one tab remembers. */
    everything: async () =>
      JSON.stringify([await found(), await page.evaluate(() => JSON.stringify(localStorage))]),
    /** Hold the store, as a slow or busy disk would. Everything else has to queue. */
    async busy() {
      await page.evaluate(async () => {
        const db = await new Promise<IDBDatabase>((resolve) => {
          const request = indexedDB.open("snowblocks");
          request.onsuccess = () => resolve(request.result);
        });
        const store = db.transaction("workspaces", "readwrite").objectStore("workspaces");
        const held = { until: false };
        Object.assign(globalThis, { held });
        await new Promise<void>((resolve) => {
          const spin = () => {
            resolve();
            if (held.until) return db.close();
            store.get("nothing").onsuccess = spin;
          };
          spin();
        });
      });
      return () =>
        page.evaluate(
          () => void ((globalThis as unknown as { held: { until: boolean } }).held.until = true),
        );
    },
  };
}
export type Device = Awaited<ReturnType<typeof deviceOf>>;

/**
 * Everything the page has in its document from the start: after each change to it and in
 * each painted frame. That includes titles and accessible names.
 */
export async function record(page: Page) {
  await page.addInitScript(() => {
    const frames = new Set<string>();
    const note = () =>
      void frames.add(document.title + "\n" + (document.documentElement?.outerHTML ?? ""));
    const frame = () => (note(), requestAnimationFrame(frame));
    new MutationObserver(note).observe(document, {
      ...{ subtree: true, childList: true, attributes: true, characterData: true },
    });
    frame();
    Object.assign(globalThis, { recordedFrames: () => [...frames] });
  });
  return () =>
    page.evaluate(() =>
      (globalThis as unknown as { recordedFrames: () => string[] }).recordedFrames(),
    );
}
