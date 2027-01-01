/** Who wants to hear when something changes, by its name. */
export function createTold() {
  const watching = new Map<string, Set<() => void>>();
  /** What changed while nobody wants to hear of it. */
  let later: Set<string> | undefined;
  const tell = (name: string) => watching.get(name)?.forEach((changed) => changed());
  return {
    tell: (name: string, isUrgent = false) => {
      if (later && !isUrgent) later.add(name);
      else tell(name);
    },
    /** Say nothing that can wait until the returned function is called, and then all of it. */
    hush: () => {
      const all = (later = new Set<string>());
      return () => {
        if (later === all) later = undefined;
        all.forEach(tell);
      };
    },
    isWatched: (name: string) => watching.has(name),
    watch: (name: string, changed: () => void) => {
      const all = watching.get(name) ?? new Set();
      watching.set(name, all.add(changed));
      return () => {
        all.delete(changed);
        if (!all.size && watching.get(name) === all) watching.delete(name);
      };
    },
  };
}
