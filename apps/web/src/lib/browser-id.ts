import { uuid } from "@snowblocks/api-client";

// Only public IDs belong here. History state keeps the current page retryable
// after reload when Web Storage is blocked. Neither store is required to run.
const memory = new Map<string, string>();
type Store = "localStorage" | "sessionStorage";

export function readId(store: Store, key: string) {
  let id: unknown;
  try {
    id = window[store].getItem(key) ?? history.state?.[key];
  } catch {
    id = history.state?.[key];
  }
  return typeof id === "string" && uuid.test(id) ? id : memory.get(key);
}

export function saveId(store: Store, key: string, id?: string) {
  if (id) memory.set(key, id);
  else memory.delete(key);
  try {
    if (id) window[store].setItem(key, id);
    else window[store].removeItem(key);
  } catch {
    try {
      const state = { ...history.state };
      if (id) state[key] = id;
      else delete state[key];
      history.replaceState(state, "");
    } catch {
      // A restricted browser can still use the in-memory copy.
    }
  }
}

/** Forget what only this page remembers under a key with this ID. */
export function forgetNaming(id: string) {
  for (const key of memory.keys()) if (key.includes(id)) memory.delete(key);
}
