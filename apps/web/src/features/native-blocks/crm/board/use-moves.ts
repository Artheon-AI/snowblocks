import { useState } from "react";

import { useSay, useTell } from "@/features/records/messages";
import { useCount } from "@/features/records/record-mark";
import { useSource } from "@/features/records/source";
import { recordKinds } from "@/features/native-blocks/crm/kinds";
import type { RecordKind } from "@/lib/place";
import { MOST_AT_ONCE } from "@/sync/records/acts";
import type { CardPlace } from "@/sync/records/types";
import { counted, isEnd, type Lane } from "./words";

/** One that stands there is above it, or it is above the first one. */
const placeIn = (rest: string[], at: number): CardPlace | undefined =>
  at > 0 && rest[at - 1] ? { below: rest[at - 1]! } : rest[0] ? { above: rest[0] } : undefined;

/**
 * Moving cards, by what somebody sees on the board: into another column, or to another place in
 * their own. Whoever cannot see it hears where they are.
 */
export function useMoves({
  kind,
  lanes,
  isSorted,
}: {
  kind: RecordKind;
  lanes: (Lane & { isOpen: boolean })[];
  isSorted: boolean;
}) {
  const { records } = useSource();
  const [tell, say] = [useTell(), useSay()];
  const count = useCount("card");
  const [said, setSaid] = useState("");
  const { board: column = "" } = recordKinds[kind];
  const laneOf = (id: string) => lanes.find(({ ids }) => ids.includes(id));
  const lane = (stage: string) => lanes.find((one) => one.stage === stage);
  const onBoard = (ids: string[]) => {
    const own = new Set(ids);
    return lanes.flatMap((one) => one.ids.filter((id) => own.has(id)));
  };
  const nameOf = (ids: string[]) =>
    ids.length === 1 ? (records.called(ids[0]!) ?? "") : count(ids.length);

  /** Gives false where nothing changed. */
  function move(ids: string[], to: string, place?: CardPlace) {
    const from = new Map(
      ids.flatMap((id) => {
        const stage = laneOf(id)?.stage;
        return stage === undefined ? [] : [[id, stage] as const];
      }),
    );
    if (ids.length > MOST_AT_ONCE) {
      say(`Up to ${String(MOST_AT_ONCE)} can be moved at once`);
      return false;
    }
    records.move({ kind, column, ids, to, place, from, stood: onBoard(ids) });
    const goal = lane(to);
    const moved = ids.filter((id) => from.get(id) !== to);
    setSaid(`${nameOf(moved)} moved to ${goal?.option.name ?? ""}`);
    return true;
  }
  /** Put them before so many of the other cards of this column. */
  function put(ids: string[], stage: string, at: number) {
    const goal = lane(stage);
    if (!goal) return false;
    const own = new Set(ids);
    const rest = goal.ids.filter((id) => !own.has(id));
    const isOwn = ids.every((id) => goal.ids.includes(id));
    if (!isOwn) return move(ids, stage, isSorted ? undefined : placeIn(rest, at));
    // On a sorted board, and among what has ended, they go back to where they belong.
    if (isSorted || isEnd(goal)) return false;
    const next = rest.toSpliced(at, 0, ...ids);
    if (next.every((id, place) => id === goal.ids[place])) return false;
    if (!move(ids, stage, placeIn(rest, at))) return false;
    setSaid(
      `${nameOf(ids)}, place ${counted(at + 1)} of ${counted(goal.count)} in ${goal.option.name}`,
    );
    return true;
  }
  return {
    /** What whoever does not see the board hears. */
    said,
    laneOf,
    onBoard,
    move,
    put,
    /** The next open column on this side. What has ended comes after the last one. */
    beside(id: string, by: 1 | -1) {
      const open = lanes.filter((one) => !isEnd(one));
      const from = laneOf(id);
      const at = open.findIndex((one) => one === from);
      return open[at < 0 ? (by < 0 ? open.length - 1 : open.length) : at + by];
    },
    /** One place up or down, with those of the same column that are ticked too. */
    shift(id: string, all: string[], by: 1 | -1) {
      const from = laneOf(id);
      if (!from) return false;
      if (isSorted) {
        // Said twice in a row it is another text, or nobody hears it again.
        const says = "This board is sorted, so cards keep that order";
        setSaid((last) => (last === says ? `${says}.` : says));
        return false;
      }
      const own = new Set(all);
      const ids = from.ids.filter((one) => own.has(one));
      const rest = from.ids.filter((one) => !own.has(one));
      const at = from.ids.slice(0, from.ids.indexOf(ids[0]!)).length + by;
      return at >= 0 && at <= rest.length && put(ids, from.stage, at);
    },
    /** Somebody who only looks wants to move one. */
    refuse: () =>
      tell("You can look at everything here", {
        why: "To change something, ask an Admin for the role of an Editor.",
      }),
  };
}
