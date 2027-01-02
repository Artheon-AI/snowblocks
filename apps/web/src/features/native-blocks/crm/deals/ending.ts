import { isOffered } from "@/sync/records/columns";
import type { Move } from "@/sync/records/moves";
import type { Act, Filter } from "@/sync/records/act";
import { isLarge } from "@/sync/records/acts";
import { newName } from "@/sync/records/newcomers";
import type { RecordsOfPage } from "@/sync/records/records";
import type { Also } from "@/sync/records/steps";
import type { Option } from "@/sync/records/types";
import { todayIn } from "@/lib/days";
import { hasEnded, type Standing } from "./days";

const stageOfDeal = { kind: "deal", column: "stage" };
/** What somebody saw of the deals that they move. */
type How = Pick<Move, "place" | "from" | "stood" | "filter">;
/** What a window asks before anything is saved. */
export type Asking =
  | {
      window: "lost";
      ids: string[];
      to: string;
      how: How;
      /** What they typed before it was refused. */
      typed?: Also | undefined;
    }
  | { window: "pause"; id: string }
  /** The stages and the reasons themselves, from one of the stages. */
  | { window: "stages"; start?: string | undefined };

/** The stages, as the team has them now. */
export function stagesOf(records: RecordsOfPage): Option[] {
  const is = records.column(stageOfDeal)?.is;
  return is?.type === "choice" ? is.options : [];
}
export const dealOf = (records: RecordsOfPage, id: string) =>
  records.seen(id) as Standing | undefined;

/**
 * Where a deal goes that somebody opens again: a lost one to the stage that it was lost in, and a
 * won one to the last that is open. If that is gone, it is the first one, as the server does it.
 */
export function reopensIn(options: Option[], { stage, lost_in: lostIn }: Standing) {
  const open = options.filter((one) => !hasEnded(one) && isOffered(one));
  const isWon = options.find(({ id }) => id === stage)?.means === "won";
  return (isWon ? open.at(-1) : open.find(({ id }) => id === lostIn)) ?? open[0];
}

/**
 * The one way in which a deal gets to a stage, wherever somebody says so: the board, a menu, its
 * page, a cell, or several at once. A loss asks why first. A win and any other stage are saved at
 * once, and the messages say what became of that.
 */
export function endingOf(records: RecordsOfPage, zone: string, ask: (asking: Asking) => void) {
  /** Gives false where it asks first. */
  function move(ids: string[], to: string, how: How = {}) {
    const means = stagesOf(records).find(({ id }) => id === to)?.means;
    const isElsewhere = (id: string) => (how.from?.get(id) ?? dealOf(records, id)?.stage) !== to;
    // Of more than one save takes nobody read each one.
    const others = means !== "lost" ? [] : isLarge(ids) ? ids : ids.filter(isElsewhere);
    if (others.length) {
      ask({ window: "lost", ids: others, to, how });
      return false;
    }
    records.move({ ...stageOfDeal, ids, to, ...how, today: todayIn(zone) });
    return true;
  }
  return {
    move,
    /** Every stage goes that way, also where a cell says it. */
    choose(ids: string[], at: { kind: string; column: string }, next: string, filter?: Filter) {
      if (at.kind !== stageOfDeal.kind || at.column !== stageOfDeal.column) return false;
      // A stage that is added with the value is open, so there is nothing to ask or to say.
      if (newName(next) !== undefined) return false;
      move(ids, next, { filter });
      return true;
    },
    /** Change why a deal was lost. */
    askWhy(id: string) {
      const to = dealOf(records, id)?.stage;
      if (to) ask({ window: "lost", ids: [id], to, how: {} });
    },
    reopen(id: string) {
      const deal = dealOf(records, id);
      const to = deal && reopensIn(stagesOf(records), deal);
      if (to) move([id], to.id);
    },
    pause: (id: string) => ask({ window: "pause", id }),
    /** Ask again why, with what they typed, after the server refused that. */
    again({ what, kept = [] }: Act) {
      if ((what.did !== "moved" && what.did !== "noted") || !what.also) return undefined;
      const { to, also: typed } = what;
      const ids = kept.length ? kept.map(({ id }) => id) : what.ids;
      return () => ask({ window: "lost", ids, to, how: {}, typed });
    },
  };
}
export type Ending = ReturnType<typeof endingOf>;
