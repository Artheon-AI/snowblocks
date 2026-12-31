import { useEffect, useMemo, useState } from "react";

import { useSource } from "@/features/records/source";
import type { RecordKind } from "@/lib/place";
import { calledBy } from "@/sync/records/columns";
import type { RecordsOfPage } from "@/sync/records/records";
import type { Query, RecordData } from "@/sync/records/types";
import { namesIn, recordIn, type Known, type Read } from "./line";

/** So long nobody types before records are looked for. */
const PAUSE = 150;
/** A filter has no more conditions, and nobody names more records in one line. */
const [MOST_WORDS, MOST_PAIRS] = [20, 4];

type Deal = RecordData & { closed?: string | null };
type Worked = RecordData & { open_deals?: unknown };
/** The order in which the ones that somebody means come first, and which of them are worked on. */
const kinds: Record<
  RecordKind,
  {
    sort?: Query["sort"];
    isWorkedOn: (one: RecordData) => boolean;
    /** Finds those alone, where no order brings them first. */
    workedOn?: Query["where"];
  }
> = {
  // Empty is no open deal, and 0 is one without a value.
  company: {
    sort: [{ field: "open_deals", descending: true }],
    isWorkedOn: (one) => (one as Worked).open_deals != null,
  },
  contact: {
    sort: [{ field: "open_deals", descending: true }],
    isWorkedOn: (one) => (one as Worked).open_deals != null,
  },
  deal: {
    isWorkedOn: (one) => !(one as Deal).closed,
    workedOn: [{ field: "closed", is: "empty" }],
  },
};

/** Every record that a line with these words can be about. Nothing if the server did not say. */
export async function lookFor(
  records: Pick<RecordsOfPage, "firstOf">,
  words: string[],
): Promise<Known[] | undefined> {
  if (!words.length) return [];
  const any = words
    .slice(0, MOST_WORDS)
    .map((value) => ({ field: "name", is: "contains" as const, value }));
  // Of many called Nora only the two words together find Nora Berg.
  const pairs = words.slice(1, 1 + MOST_PAIRS).map((word, at) => `${words[at]!} ${word}`);
  const found = await Promise.all(
    (Object.keys(kinds) as RecordKind[]).map(async (kind) => {
      const { sort, isWorkedOn, workedOn } = kinds[kind];
      const query: Query = { kind, any, ...(sort && { sort }) };
      const first = await records.firstOf(query);
      if (!first) return undefined;
      const isAll = first.count <= first.rows.length;
      const more = isAll
        ? []
        : await Promise.all([
            ...pairs.map((search) => records.firstOf({ kind, search, ...(sort && { sort }) })),
            // An open one can stand behind fifty that are over.
            ...(workedOn ? [records.firstOf({ ...query, where: workedOn })] : []),
          ]);
      if (more.some((one) => !one)) return undefined;
      const rows = [first, ...more].flatMap((one) => one!.rows);
      return [...new Map(rows.map((one) => [one.id, one])).values()].map((one): Known => ({
        kind,
        id: one.id,
        name: calledBy(one),
        isWorkedOn: isWorkedOn(one),
      }));
    }),
  );
  return found.some((one) => !one) ? undefined : found.flatMap((one) => one!);
}

/**
 * The record that a line is about, by the names in it. `isKnown` says that every word of the line was
 * looked for. Until then it is one that the words before it found, or none.
 */
export function useRecordIn(read: Read, isOff = false) {
  const { records } = useSource();
  const [answer, setAnswer] = useState<{ words: string; all: Known[] }>();
  const words = isOff ? "" : namesIn(read).join(" ");
  useEffect(() => {
    if (!words) return;
    let isLate = false;
    const timer = setTimeout(
      () =>
        void lookFor(records, words.split(" ")).then((all) => {
          if (all && !isLate) setAnswer({ words, all });
        }),
      PAUSE,
    );
    return () => {
      isLate = true;
      clearTimeout(timer);
    };
  }, [records, words]);
  const { rest } = read;
  const record = useMemo(
    () => (words && answer ? recordIn({ rest }, answer.all) : undefined),
    [words, answer, rest],
  );
  return { record, isKnown: !words || answer?.words === words };
}

/** So long Enter waits for the answer about a name. */
const PATIENCE = 6_000;
/** The same once, for whoever pressed Enter before the names were looked for. */
export async function recordNamed(records: RecordsOfPage, read: Read) {
  const all = await Promise.race([
    lookFor(records, namesIn(read)),
    new Promise<undefined>((go) => setTimeout(() => go(undefined), PATIENCE)),
  ]);
  return all && { record: recordIn(read, all) };
}
