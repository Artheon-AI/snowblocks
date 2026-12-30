import { createContext, use } from "react";

import { useSay, useTell } from "@/features/records/messages";
import { reasonFor } from "@/features/records/notice";
import { useSource } from "@/features/records/source";
import { dayInside, todayIn } from "@/lib/days";
import type { Ending } from "./ending";

/** Missing for whoever only looks. The object stays the same. */
export const EndingOfDeals = createContext<Ending | undefined>(undefined);
export const useEnding = () => use(EndingOfDeals);

/** Lets a deal rest until a day, or go on now, and says so. */
export function useRest() {
  const { records, zone, people } = useSource();
  const [say, tell] = [useSay(), useTell()];
  return async (id: string, until: string) => {
    const at = { kind: "deal", id, column: "paused_until" };
    const name = records.called(id) ?? "";
    records.set(at, until);
    await records.settled(id);
    const cell = records.cell(at);
    if (cell.state === "unknown") return;
    if (cell.state) {
      // Nobody typed anything here that would be lost.
      const why = records.barred(at) ?? reasonFor(cell, records.column(at)!, String, people);
      records.useSaved(at);
      return tell(until ? `${name} is not paused` : `${name} stays paused`, { why });
    }
    say(
      until
        ? `${name} is paused until ${dayInside(until, todayIn(zone))}`
        : `${name} is no longer paused`,
      { isChange: true },
    );
  };
}
