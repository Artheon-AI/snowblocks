import type { components } from "@snowblocks/api-client";
import type { QueryClient } from "@tanstack/react-query";

import type { Arranging, Layout, Rail } from "./layout";
import type { Point } from "./live";
import type { Queued } from "./queue";
import type { RecordsOfPage } from "./records/records";
import { leaveOver, mineOf, type Ending } from "./records/writings";
import type { Block, Details, Editable, Problem, Seen, WorkspaceName } from "./types";

/** An edit that is not known to be saved. */
export type Edit = Queued & {
  /** Its block, or `WORKSPACE`. */
  block_id: string;
  /** What it changes, as the person had it on screen. Someone may remove a block since. */
  before: Editable;
  set: Partial<Details>;
  /**
   * What the person saw in those fields, and what earlier edits of theirs may have
   * left there. Anything else is news to them.
   */
  saw: Seen;
  /** The saved version it is checked against, and what that relies on. Both stay once sent. */
  version: number;
  seen: Point[];
  problem?: Problem;
  /** Earlier refused edits to the same block that became part of this one. */
  joined?: string[];
};
/** What only the reply to it said was saved. `by` is the mark of the point that stands for it. */
export type Replied = { by: string } & ({ edit: Edit } | { arranging: Arranging } | Undone);
/** Something a restore undid that was finished here, so nothing on screen would say so. */
export type Undone = { block_id: string; name: string; was: "added" | "shared" | "removed" };
/** What this page did, as far as the list does not say it yet. */
export type Work = {
  /** Answers that may be ahead of the list: a block, or null once anyone removed it. */
  confirmed: Record<string, Block | null>;
  /** Blocks among those that the instance said it does not have, without naming a change. */
  missing: string[];
  /** In the order they were made. */
  edits: Edit[];
  /** The newest layout an answer brought. The list may be ahead of it by now. */
  layout?: Layout | undefined;
  /** The same for the name of the workspace. */
  named?: WorkspaceName | undefined;
  /** What the person did to their own rail. */
  rail: Rail;
  /**
   * Every point in the instance's history that this page relies on, with its list. Each
   * request names them, and an answer proves those it was asked with. It is one point,
   * except while answers overlap. See `relied` for how many a request can name.
   */
  seen: Point[];
  /**
   * What no list and no change told of yet, in the order of the replies. The instance can
   * go back to a copy from before it, and the page only learns that when it asks next.
   */
  replied: Replied[];
  /**
   * What each addition, removal and sharing relies on, by operation, until the instance answers it.
   * They wait in a window of their own and not among the edits.
   */
  asked: Record<string, Point[]>;
  /** Counts the complete lists that this page has read. */
  lists: number;
  /** Counts the histories that this page has followed. A restored instance starts another. */
  history: number;
  /** The person was not told yet that the last one ended, and what went with it. */
  restored: boolean;
  undone: Undone[];
  /** The records that this page has. They change in there, and nothing that reads the work hears it. */
  records?: RecordsOfPage;
  /** How many cells of records have something that is not known to be saved. */
  unsaved: number;
};
export const noWork: Work = {
  ...{ confirmed: {}, missing: [], edits: [], rail: { acts: [], made: [] } },
  ...{ seen: [], replied: [], asked: {}, lists: 0, history: 0, restored: false, undone: [] },
  unsaved: 0,
};

type Context = components["schemas"]["WorkspaceContext"];
const works = ["work"] as const;
/**
 * Where one membership's work is kept. It outlasts the page that shows it, so that
 * an answer finds its edit after the person went to another workspace and back.
 */
export const workKey = (context: Context) => [...works, context] as const;
/** Drop the work of every membership that this person no longer has. */
export function forgetWork(
  cache: QueryClient,
  ended: (context: Context) => boolean,
  ending?: Ending,
) {
  for (const [context, work] of worksIn(cache)) {
    if (!work?.records || !ended(context)) continue;
    work.records.uploads.end();
    const left = work.records.writing.end(ending === "signed out");
    const { actor, workspace_id } = context;
    if (ending === "access ended")
      leaveOver(left.map((one) => ({ ...actor, workspace_id, id: one.id, texts: mineOf(one) })));
  }
  cache.removeQueries({
    queryKey: works,
    predicate: ({ queryKey }) => ended((queryKey as ReturnType<typeof workKey>)[1]),
  });
}
/** The work of every membership that this cache has. */
export const worksIn = (cache: QueryClient) =>
  cache
    .getQueriesData<Work>({ queryKey: works })
    .map(([key, work]) => [(key as unknown as ReturnType<typeof workKey>)[1], work] as const);
