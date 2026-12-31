import type { components } from "@snowblocks/api-client";

import { forgetUndos } from "./records/undos";
import { forgetWritings, type Ending } from "./records/writings";

/**
 * What this device keeps of a workspace, so that opening it again needs little from the
 * instance: the confirmed blocks, the name of the workspace, the member's own layout
 * and the position of all three.
 *
 * It is a copy that may be lost at any time. Without it, or without a browser that
 * stores anything, a page reads the whole list as on a first visit. Nothing here fails
 * for its caller, and no page waits for it for long.
 *
 * One record holds all of it and is written in one transaction. A browser that ends
 * halfway leaves the record from before. A sum over the text tells a damaged one.
 *
 * Whoever reads a record may not show it. The instance has to confirm first that this
 * person still has the membership and role it was read with, and still has the history
 * it belongs to. `useAccess` asks for that.
 *
 * Deleting has to win over every write, also one of another window or one that is under
 * way. So a page writes with a permit that it got from the record, and deleting takes the
 * permit along. The order makes that safe: a page gets its permit first and then asks
 * the instance whether it has access. If access ends later, whoever learns of it deletes
 * the permit. If it ended before, the answer is no and the page never writes.
 */
export type Kept = {
  membership_id: string;
  role: components["schemas"]["Role"];
  position: number;
  mark: string;
  blocks: components["schemas"]["Block"][];
  layout: components["schemas"]["Layout"];
  workspace: components["schemas"]["WorkspaceName"];
};
type Actor = components["schemas"]["AccountContext"];
/** Instance, account and workspace. */
type Key = [string, string, string];
type Stored = {
  format: number;
  used_at: number;
  membership_id: string;
  permit: string;
  /** What is kept, as JSON. Nothing yet, or not any more, without it. */
  text?: string;
  sum?: number;
};

/** Raise it when `Kept` or anything in it changes. Records in another format are dropped. */
const FORMAT = 4;
const NAME = "snowblocks";
const STORE = "workspaces";
/** Several businesses, each with some hundred blocks. Anything beyond that is read again. */
const MOST_WORKSPACES = 10;
const MOST_CHARACTERS = 2_000_000;
const LONGEST = 30 * 24 * 60 * 60 * 1000;

function sumOf(text: string) {
  let sum = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) sum = Math.imul(sum ^ text.charCodeAt(i), 0x01000193);
  return sum;
}
function read({ text, sum }: Stored): Kept | undefined {
  if (typeof text !== "string" || sumOf(text) !== sum) return undefined;
  return JSON.parse(text) as Kept;
}

let connection: Promise<IDBDatabase> | undefined;
function connect() {
  const opening = (connection ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(NAME, 1);
    request.onupgradeneeded = () =>
      // Finds what to delete without reading every record.
      request.result
        .createObjectStore(STORE)
        .createIndex("use", ["format", "used_at", "membership_id"]);
    request.onsuccess = () => {
      const { result } = request;
      const lost = () => {
        if (connection === opening) connection = undefined;
      };
      result.onclose = lost;
      result.onversionchange = () => (lost(), result.close());
      resolve(result);
    };
    request.onerror = () => reject(request.error!);
  }));
  opening.catch(() => {
    if (connection === opening) connection = undefined;
  });
  return opening;
}
/** Everything, whatever it is. The only way out of a store that cannot be used. */
const destroy = () =>
  new Promise<void>((resolve, reject) => {
    connection = undefined;
    const request = indexedDB.deleteDatabase(NAME);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error!);
  });

/** Run one transaction. The answer is there once it is stored. */
async function transact<T>(
  work: (store: IDBObjectStore, answer: (value: T) => void) => void,
): Promise<T | undefined> {
  const db = await connect();
  return new Promise((resolve, reject) => {
    const change = db.transaction(STORE, "readwrite");
    let result: T | undefined;
    change.oncomplete = () => resolve(result);
    change.onabort = () => reject(change.error!);
    work(change.objectStore(STORE), (value) => (result = value));
  });
}
const quietly = <T>(work: Promise<T>): Promise<T | undefined> => work.catch(() => undefined);

/** Go through all records without reading what they hold. */
function survey(
  store: IDBObjectStore,
  look: (key: Key, use: { format: number; used_at: number; membership_id: string }) => void,
  done: () => void,
) {
  const strange = { format: 0, used_at: 0, membership_id: "" };
  const all = store.getAllKeys();
  all.onsuccess = () => {
    const unseen = new Map(all.result.map((key) => [JSON.stringify(key), key]));
    const cursor = store.index("use").openKeyCursor(null, "prev");
    cursor.onsuccess = () => {
      const at = cursor.result;
      if (at) {
        const [format, used_at, membership_id] = at.key as [number, number, string];
        unseen.delete(JSON.stringify(at.primaryKey));
        look(at.primaryKey as Key, { format, used_at, membership_id });
        return at.continue();
      }
      // Not in the index, so nothing that this client writes.
      for (const key of unseen.values()) look(key as Key, strange);
      done();
    };
  };
}

/** Lets one page write one workspace, until anyone deletes what is kept of it. */
export type Keeper = {
  /** Replace what is kept. */
  keep: (kept: Kept) => void;
  /** Forget what is kept, because the workspace is another one now, and go on from there. */
  renew: () => void;
};

/**
 * Look up a workspace, and get ready to keep it. Ask the instance about access after
 * this, never before. Nothing is returned when this device cannot store anything.
 */
export async function lookUp(
  { instance_id, account_id }: Actor,
  workspace_id: string,
): Promise<{ kept: Kept | undefined; keeper: Keeper } | undefined> {
  const key: Key = [instance_id, account_id, workspace_id];
  let permit: string = crypto.randomUUID();
  const attempt = () =>
    transact<{ permit: string; kept: Kept | undefined }>((store, answer) => {
      let others = 0;
      // Only here is it this page's turn. By an earlier time, what another window kept
      // while this one waited would come from the future.
      const current = ({ format, used_at }: { format: number; used_at: number }) => {
        const age = Date.now() - used_at;
        return format === FORMAT && age >= 0 && age < LONGEST;
      };
      survey(
        store,
        (other, use) => {
          if (String(other) === String(key)) return;
          if (!current(use) || ++others >= MOST_WORKSPACES) store.delete(other);
        },
        () => {
          const request = store.get(key);
          request.onsuccess = () => {
            const found = request.result as Stored | undefined;
            if (found && current(found) && typeof found.permit === "string") {
              const kept = read(found);
              if (kept || found.text === undefined) return answer({ permit: found.permit, kept });
            }
            const empty = { format: FORMAT, used_at: Date.now(), membership_id: "", permit };
            store.put(empty satisfies Stored, key);
            answer({ permit, kept: undefined });
          };
        },
      );
    });
  const found = await quietly(attempt().catch(() => destroy().then(attempt)));
  if (!found) return undefined;
  permit = found.permit;
  /** Only while the permit is good. */
  const replace = (record: Pick<Stored, "membership_id" | "text" | "sum">, another?: string) =>
    void quietly(
      transact<void>((store) => {
        const request = store.get(key);
        request.onsuccess = () => {
          if ((request.result as Stored | undefined)?.permit !== permit) return;
          const next = another ?? permit;
          const all = { format: FORMAT, used_at: Date.now(), permit: next, ...record };
          const written = store.put(all satisfies Stored, key);
          written.onsuccess = () => (permit = next);
        };
      }),
    );
  return {
    kept: found.kept,
    keeper: {
      keep(kept) {
        const text = JSON.stringify(kept);
        const { membership_id } = kept;
        replace(
          text.length <= MOST_CHARACTERS
            ? { membership_id, text, sum: sumOf(text) }
            : { membership_id },
        );
      },
      // No other window may put back what it still has.
      renew: () => replace({ membership_id: "" }, crypto.randomUUID()),
    },
  };
}

/** What to forget. Records that name no membership yet hold nothing. */
export type Ended = (
  place: Actor & { workspace_id: string },
  membership_id: string | undefined,
) => boolean;

/**
 * Delete what is kept of everything that `ended` names. It waits as long as the browser
 * takes. If the browser refuses, all of it goes, and if it refuses that too, the
 * records stay on this device. They are deleted when an instance next says who is here,
 * and are never shown without its consent.
 */
export async function forget(ended: Ended, ending?: Ending): Promise<void> {
  forgetUndos(ended);
  forgetWritings(ended, ending);
  const attempt = () =>
    transact<void>((store) =>
      survey(
        store,
        (key, { membership_id }) => {
          const [instance_id, account_id, workspace_id] = Array.isArray(key) ? key : ["", "", ""];
          const place = { instance_id, account_id, workspace_id };
          if (!instance_id || ended(place, membership_id || undefined)) store.delete(key);
        },
        () => {},
      ),
    );
  await quietly(attempt().catch(destroy));
}
