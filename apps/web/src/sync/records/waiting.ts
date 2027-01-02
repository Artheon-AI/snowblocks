/** Lets somebody wait until nothing of what is under way in a record now is so any more. */
export function createWaiting(underWay: (id: string) => string[]) {
  let waiting: { id: string; those: string[]; go: () => void }[] = [];
  return {
    settled: (id: string) =>
      new Promise<void>((go) => {
        const those = underWay(id);
        if (those.length) waiting.push({ id, those, go });
        else go();
      }),
    /** Something is over. */
    free() {
      const isFree = ({ id, those }: (typeof waiting)[number]) => {
        const left = underWay(id);
        return !those.some((one) => left.includes(one));
      };
      const done = waiting.filter(isFree);
      waiting = waiting.filter((one) => !done.includes(one));
      done.forEach(({ go }) => go());
    },
  };
}
