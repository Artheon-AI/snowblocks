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

export function write(store: Store, key: string, value: string) {
  try {
    window[store].setItem(key, value);
    memory.delete(store + key);
  } catch {
    memory.set(store + key, value);
  }
  for (const listener of listeners) listener();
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
