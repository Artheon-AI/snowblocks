import { useCallback, useMemo, useSyncExternalStore } from "react";

import { useSource } from "@/features/records/source";
import type { RecordData } from "@/sync/records/types";
import { useOf, useShown } from "@/sync/records/use-records";
import { whom } from "./format";
import type { InTrash, NameOf } from "./names";

/** Today's names of whoever a note mentions. */
export function useNames(id: string): NameOf {
  const { records, members } = useSource();
  const said = useOf(records, id, () => {
    const { mentions = [] } = (records.get(id) ?? {}) as RecordData & {
      mentions?: { kind: string; id: string; name?: string | null }[];
    };
    return JSON.stringify(mentions.map((one) => [`${one.kind} ${one.id}`, one.name]));
  });
  return useCallback(
    ({ mention, id }) => {
      const names = new Map(JSON.parse(said) as [string, string | null][]);
      const name = names.get(`${mention} ${id}`);
      // One that was just pasted is in no answer yet.
      return name ?? (mention === "member" ? members?.get(id)?.name : records.called(id));
    },
    [said, members, records],
  );
}

const mentioned = new RegExp(
  String.raw`@\[(?:${whom.filter((one) => one !== "member").join("|")}):([0-9a-f-]{36})\]`,
  "g",
);
/** The records that a text mentions. */
export const idsIn = (text: string) => [
  ...new Set([...text.matchAll(mentioned)].map(([, id]) => id!)),
];

/**
 * The same for the note that is open, where a new name shows at once, and which of them are in the
 * trash. `text` gives what it says now, also what nobody has saved yet.
 */
export function useMentioned(id: string, text: () => string): { nameOf: NameOf; inTrash: InTrash } {
  const { records } = useSource();
  const named = useNames(id);
  const all = useSyncExternalStore(
    useCallback(
      (changed: () => void) => {
        const stops = [records.watch(id, changed), records.writing.watch(id, changed)];
        return () => stops.forEach((stop) => stop());
      },
      [records, id],
    ),
    () => idsIn(text()).join(" "),
  );
  const ids = useMemo(() => all.split(" ").filter(Boolean), [all]);
  useShown(records, ids);
  const said = useSyncExternalStore(
    useCallback(
      (changed: () => void) => {
        const stops = ids.map((one) => records.watch(one, changed));
        return () => stops.forEach((stop) => stop());
      },
      [records, ids],
    ),
    () =>
      JSON.stringify(
        ids.map((one) => [
          one,
          {
            name: records.called(one),
            isErased: records.isMissing(one),
            isTrashed: !!records.get(one)?.trashed_at,
          },
        ]),
      ),
  );
  return useMemo(() => {
    const known = new Map(
      JSON.parse(said) as [string, { name?: string; isErased: boolean; isTrashed: boolean }][],
    );
    return {
      nameOf(mention) {
        const now = known.get(mention.id);
        if (now?.isErased) return undefined;
        // Until somebody says who it is, it says nothing wrong.
        return now ? (now.name ?? named(mention) ?? "…") : named(mention);
      },
      inTrash: ({ id }) => !!known.get(id)?.isTrashed,
    };
  }, [said, named]);
}
