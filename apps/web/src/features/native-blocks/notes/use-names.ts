import { useCallback } from "react";

import { useSource } from "@/features/records/source";
import type { RecordData } from "@/sync/records/types";
import { useOf } from "@/sync/records/use-records";
import type { NameOf } from "./names";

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
