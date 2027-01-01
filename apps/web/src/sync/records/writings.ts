import type { components } from "@snowblocks/api-client";

import { isRemoved, keysOf, read, removeKeys, write } from "@/lib/browser-store";
import { pagesHere, type Pages } from "@/lib/pages";
import { pack, unpack } from "./packed";
import { createTold } from "./told";
import type { Together } from "./together";
import type { KeptWriting, KeptWritings } from "./written";

type Account = components["schemas"]["AccountContext"];
type Place = Account & { workspace_id: string };

/**
 * What people wrote and the server does not have, in a store that outlives the browser.
 *
 * Each open page keeps its own texts under its own name, so two windows never write over each
 * other. What a page that is gone kept is taken over once, by one that is there. A page may only go on
 * with a text while its entry is there: if somebody signed out in another window, or took the
 * text over while this one slept, it is not theirs any more.
 *
 * The key names the account, so nobody else is shown any of it, nor told that it is there. Only signing
 * out removes what is not saved. A session or an access that ends by itself leaves it for the same
 * person.
 */
const START = "snowblocks:writing:";
/** Stands for the page of a draft that no window has open. */
const REST = "rest";
const keyOf = (...names: string[]) => START + names.join(":");
function parts(key: string) {
  const names = key.slice(START.length).split(":");
  const [instance_id = "", account_id = "", workspace_id = ""] = names;
  const [membership_id = "", page = "", id = ""] = names.slice(3);
  return { place: { instance_id, account_id, workspace_id }, membership_id, page, id };
}
const keysAt = (start: string) => keysOf("localStorage").filter((key) => key.startsWith(start));
function readAt(key: string): KeptWriting | undefined {
  try {
    return unpack(read("localStorage", key) ?? "") as KeptWriting;
  } catch {
    return undefined;
  }
}
const remove = (key: string) => removeKeys((one) => one === key);
/** Give an entry another key. Both never exist at once, or the text would be there twice. */
function move(key: string, to: string) {
  const text = read("localStorage", key);
  if (text === null) return;
  remove(key);
  // The other key can be longer, and the store full to its last letter.
  if (!write("localStorage", to, text)) write("localStorage", key, text);
}

/** An earlier version of this page kept them in the tab, and its keys named no page. */
function bringOver() {
  for (const key of keysOf("sessionStorage")) {
    const names = key.startsWith(START) ? key.slice(START.length).split(":") : [];
    const text = names.length === 5 && read("sessionStorage", key);
    if (!text) continue;
    remove(key);
    const to = keyOf(...names.slice(0, 4), crypto.randomUUID(), names[4]!);
    if (!write("localStorage", to, text)) write("sessionStorage", key, text);
  }
}

const startOf = ({ instance_id, account_id }: Account) => keyOf(instance_id, account_id, "");
/** Other windows hear of it, and give up what they have only in memory. */
const signedOut = ({ instance_id, account_id }: Account) =>
  `snowblocks:signed-out:${instance_id}:${account_id}`;

/** So long until a text is offered again that could not be taken. */
const LATER = 2_000;

/** What this page keeps for one membership. */
export function writingsOf(
  { actor, workspace_id, membership_id }: components["schemas"]["WorkspaceContext"],
  pages: Pages = pagesHere(),
): KeptWritings {
  const start = keyOf(actor.instance_id, actor.account_id, workspace_id, membership_id, "");
  const at = (id: string, page = pages.own) => `${start}${page}:${id}`;
  /** Those that the browser took. */
  const stored = new Set<string>();
  /** What waits for a word that its page is gone. */
  const asked = new Set<string>();
  let hears: Parameters<KeptWritings["watch"]>[0] | undefined;
  let later: ReturnType<typeof setTimeout> | undefined;
  /** They signed out in another window, so nothing that is still typed here is kept. */
  let isSignedOut = false;

  /** That page is gone, so what it kept goes on in this one. */
  function offer(page: string) {
    asked.delete(page);
    for (const key of hears ? keysAt(`${start}${page}:`) : []) {
      const one = readAt(key);
      if (one?.isDraft) move(key, at(one.id, REST));
      else if (one && !hears!.take(one, () => remove(key)))
        later ??= setTimeout(() => {
          later = undefined;
          look();
        }, LATER);
    }
  }
  function look() {
    for (const page of new Set(keysAt(start).map((key) => parts(key).page))) {
      if (page === REST || page === pages.own || asked.has(page)) continue;
      asked.add(page);
      pages.whenGone(page, () => offer(page));
    }
  }
  function lose(ids: string[]) {
    for (const id of ids) if (stored.delete(id)) hears?.lost(id);
  }
  function heard({ key, newValue, storageArea }: StorageEvent) {
    if (storageArea && storageArea !== window.localStorage) return;
    if (key === signedOut(actor)) {
      if (newValue === null) return;
      removeKeys((one) => one.startsWith(startOf(actor)));
      stored.clear();
      isSignedOut = true;
      hears?.lost();
    } else if (key === null || (key.startsWith(at("")) && newValue === null))
      lose([...stored].filter((id) => isRemoved("localStorage", at(id))));
    else if (key.startsWith(start) && newValue !== null) look();
  }
  /** It slept, and others may have taken it for gone. */
  const woke = () =>
    !document.hidden && lose([...stored].filter((id) => isRemoved("localStorage", at(id))));

  return {
    set(one) {
      if (isSignedOut) return "lost";
      if (stored.has(one.id) && isRemoved("localStorage", at(one.id))) {
        stored.delete(one.id);
        remove(at(one.id));
        return "lost";
      }
      // Whoever goes on typing is not leaving any more, and was not told that this goes too.
      if (read("localStorage", leaving(actor)) && saysElse(one, readAt(at(one.id))))
        endLeaving(actor);
      if (!write("localStorage", at(one.id), pack(one))) return "here";
      stored.add(one.id);
      return "kept";
    },
    delete(id) {
      stored.delete(id);
      if (read("localStorage", at(id)) === null) return;
      remove(at(id));
      // Another window can have left one of the same record, which waited for this.
      look();
    },
    watch(given) {
      hears = given;
      bringOver();
      // The same page can have been here before, until the session ended.
      offer(pages.own);
      look();
      window.addEventListener("storage", heard);
      window.addEventListener("pageshow", woke);
      document.addEventListener("visibilitychange", woke);
      return () => {
        hears = undefined;
        clearTimeout(later);
        window.removeEventListener("storage", heard);
        window.removeEventListener("pageshow", woke);
        document.removeEventListener("visibilitychange", woke);
      };
    },
    takeDraft(kind) {
      for (const key of keysAt(`${start}${REST}:`)) {
        const one = readAt(key);
        if (one?.kind !== kind) continue;
        move(key, at(one.id));
        // Another window took it in the same moment.
        if (read("localStorage", at(one.id)) === null) continue;
        if (!isRemoved("localStorage", at(one.id))) stored.add(one.id);
        return one;
      }
      return undefined;
    },
    restDraft(id) {
      if (stored.delete(id) && isRemoved("localStorage", at(id))) return;
      move(at(id), at(id, REST));
    },
  };
}

/** How many records of this person have words here that the server does not have. */
export const countWritings = (actor: Account) =>
  new Set(keysAt(startOf(actor)).map((key) => parts(key).membership_id + parts(key).id)).size;

/** They sign out, and were told that it takes this along. What others wrote here stays. */
export function forgetWritings(actor: Account) {
  removeKeys((key) => key.startsWith(startOf(actor)));
  write("localStorage", signedOut(actor), "now");
  remove(signedOut(actor));
  remove(leaving(actor));
}

/** They asked to be signed out and nobody confirmed it, so the answer can be lost. */
const leaving = ({ instance_id, account_id }: Account) => `${LEAVING}${instance_id}:${account_id}`;
const LEAVING = "snowblocks:leaving:";
/** After that it is not what they wanted a moment ago. */
const SOON = 60 * 60 * 1000;
export const beginLeaving = (actor: Account) =>
  void write("localStorage", leaving(actor), String(Date.now()));
export const endLeaving = (actor: Account) => remove(leaving(actor));
/**
 * The instance said who is signed in. Whoever wanted to sign out and is not there any more was told
 * what it takes along. Nobody else loses a word.
 */
export function settleLeaving(instance_id: string, account_id: string | undefined) {
  const start = `${LEAVING}${instance_id}:`;
  for (const key of keysAt(start)) {
    const one = { instance_id, account_id: key.slice(start.length) };
    const isSoon = Date.now() - Number(read("localStorage", key)) < SOON;
    if (one.account_id !== account_id && isSoon) forgetWritings(one);
    else remove(key);
  }
}
/** Whether a key is about what somebody wrote. Nobody removes that in passing. */
export const isWriting = (key: string) => key.startsWith(START);

/** Whoever shows what is left hears that there is less of it. */
const left = createTold();
/**
 * What somebody wrote where they have no access any more, by its field. Nothing sends it, and only
 * they see it. It stays until they are done with it.
 */
export type Left = Place & { kind: string; texts: Record<string, string> };
const mineOf = ({ own }: KeptWriting) =>
  Object.fromEntries(Object.entries(own).map(([field, { mine }]) => [field, mine]));
const saysElse = (one: KeptWriting, was: KeptWriting | undefined) =>
  JSON.stringify(mineOf(one)) !== JSON.stringify(was && mineOf(was));
/**
 * Where that is, with a space between each. It is what this person has of memberships that are not
 * among `memberships`. Of those among `readers` it is what waits in a window that they cannot open.
 */
export const leftOf = (actor: Account, memberships: string[], readers: string[] = []) =>
  keysAt(startOf(actor))
    .filter((key) => {
      const { membership_id } = parts(key);
      if (readers.includes(membership_id)) return !!readAt(key)?.isDraft;
      return !memberships.includes(membership_id);
    })
    .join(" ");
export function readLeft(key: string, rules: Rules): Left | undefined {
  const one = readAt(key);
  return one && { ...parts(key).place, kind: one.kind, texts: wroteIn(one, rules) };
}
/** How each field is written, by its name. */
export type Rules = Record<string, Pick<Together, "wrote">>;
/** What only this person wrote in it. The rest others wrote, where this person has no access. */
const wroteIn = ({ own }: KeptWriting, rules: Rules) =>
  Object.fromEntries(
    Object.entries(own)
      .map(([field, one]) => [field, rules[field]?.wrote(one) ?? one.mine] as const)
      .filter(([, mine]) => mine),
  );
/** They are done with it. */
export function forgetLeft(key: string) {
  remove(key);
  left.tell("left");
}
export function watchLeft(changed: () => void) {
  const stop = left.watch("left", changed);
  window.addEventListener("storage", changed);
  return () => {
    stop();
    window.removeEventListener("storage", changed);
  };
}
/** Keep only what they wrote of it. The rest belongs to a workspace that they cannot open. */
export function stripLeft(actor: Account, memberships: string[], rules: Rules) {
  bringOver();
  for (const key of leftOf(actor, memberships).split(" ")) {
    const one = readAt(key);
    if (!one) continue;
    const { kind, id, isDraft } = one;
    const own = Object.entries(wroteIn(one, rules)).map(
      ([field, mine]) => [field, { base: "", saved: "", mine }] as const,
    );
    // They only took something out, so there is no word to copy.
    if (!own.length) {
      remove(key);
      continue;
    }
    const text = pack({ kind, id, version: 0, own: Object.fromEntries(own), isDraft });
    if (text !== read("localStorage", key)) write("localStorage", key, text);
  }
  left.tell("left");
}
