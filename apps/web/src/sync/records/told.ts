/** Who wants to hear when something changes, by its name. */
export function createTold() {
  const watching = new Map<string, Set<() => void>>();
  return {
    tell: (name: string) => watching.get(name)?.forEach((changed) => changed()),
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
