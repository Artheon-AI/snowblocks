import { useEffect, useState, useSyncExternalStore } from "react";

import type { RecordsOfPage } from "./records";
import type { Query } from "./types";

/** What somebody goes through from one record to the next: a list, or the cards of a board. */
export function useOrder(records: RecordsOfPage, query: Query) {
  const list = records.orderOf(query);
  useEffect(() => list.show(), [list]);
  return { list, ...useSyncExternalStore(list.watch, list.get) };
}

/**
 * The board that somebody sorts, filters and searches. The cards of the last one stay until there
 * is an answer about the new one, and `isReading` is true meanwhile. `board` is the one that the
 * cards are of.
 */
export function useBoard(records: RecordsOfPage, query: Query) {
  const board = records.board(query);
  useEffect(() => board.show(), [board]);
  const now = useSyncExternalStore(board.watch, board.get);
  const [last, setLast] = useState({ records, board });
  const before = useSyncExternalStore(last.board.watch, last.board.get);
  const isReading = !now.stages && !now.failed && !now.missing;
  const isOther = last.records !== records;
  if (last.board !== board && (isOther || !isReading)) setLast({ records, board });
  if (isOther || !isReading) return { board, ...now, isReading: false };
  return { board: last.board, ...before, isReading: true };
}
