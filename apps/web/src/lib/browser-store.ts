type Store = "localStorage" | "sessionStorage";

// Stands in for a store the browser blocks or that is full.
const memory = new Map<string, string>();
const listeners = new Set<() => void>();

export function read(store: Store, key: string): string | null {
  const own = memory.get(store + key);
  if (own !== undefined) return own;
  try {
    return window[store].getItem(key);
  } catch {
    return null;
  }
}

/** False if the browser did not take it, so it is there only as long as this page. */
export function write(store: Store, key: string, value: string) {
  let isKept = true;
  try {
    window[store].setItem(key, value);
    memory.delete(store + key);
  } catch {
    memory.set(store + key, value);
    isKept = false;
  }
  for (const listener of listeners) listener();
  return isKept;
}

/** Whether the browser itself lost what it once had, because somebody removed it. */
export function isRemoved(store: Store, key: string) {
  try {
    return window[store].getItem(key) === null;
  } catch {
    return false;
  }
}

/** The names of everything that is kept there. */
export function keysOf(store: Store): string[] {
  const own = [...memory.keys()].flatMap((k) =>
    k.startsWith(store) ? [k.slice(store.length)] : [],
  );
  let saved: string[] = [];
  try {
    saved = Object.keys(window[store]);
  } catch {
    // Nothing can be there.
  }
  return [...new Set([...own, ...saved])];
}

/** Hear of every write to either store, here or in another window. */
export function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

/** Remove everything with such a key, wherever it is. */
export function removeKeys(ended: (key: string) => boolean) {
  let removed = false;
  for (const store of ["localStorage", "sessionStorage"] as const)
    for (const key of keysOf(store).filter(ended)) {
      memory.delete(store + key);
      try {
        window[store].removeItem(key);
      } catch {
        // Nothing can be there.
      }
      removed = true;
    }
  if (removed) for (const listener of listeners) listener();
}
