import {
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type RefObject,
} from "react";

import { useCrm } from "@/features/native-blocks/crm/around";
import { useOnPage } from "@/features/native-blocks/crm/on-page";
import { useUndoLast } from "@/features/records/messages";
import { useSource } from "@/features/records/source";
import { isFree } from "@/lib/focus";
import { hasWindow, isUndoKey } from "@/lib/keys";
import type { RecordData } from "@/sync/records/types";
import { useOf } from "@/sync/records/use-records";

type Deal = RecordData & { closed?: string | null };

/** The cursor came into the empty line by itself. As long as nothing is typed, they mean the finish. */
export function useUndoWhileEmpty() {
  const undoLast = useUndoLast();
  return (event: KeyboardEvent) => {
    const { target } = event;
    const isEmpty = target instanceof HTMLInputElement && !target.value;
    if (!isEmpty || !isUndoKey(event.nativeEvent) || event.repeat) return;
    event.preventDefault();
    undoLast();
  };
}

/**
 * Whether the line that adds a task asks what comes next, on the page of a deal whose last task
 * somebody finished. Then it gets the cursor, unless they are at something else.
 */
export function useQuestion(
  id: string,
  {
    count,
    box,
    line,
  }: {
    /** How many open tasks the record has. Nothing until that is known. */
    count: number | undefined;
    /** The tasks of the record, and the line below them. */
    box: RefObject<HTMLElement | null>;
    line: RefObject<HTMLInputElement | null>;
  },
) {
  const { records, canEdit } = useSource();
  const { questions } = useCrm();
  const { isCovered, isInPeek, isPart } = useOnPage();
  const question = useSyncExternalStore(questions.watch, () => questions.of(id));
  const isOpen = useOf(records, id, () => {
    const deal = records.get(id) as Deal | undefined;
    return !!deal && !deal.closed && !deal.trashed_at;
  });
  const isFromHere = !!question && questions.isFromPage(question);
  // Whoever goes through tasks is asked there.
  const isWanted = !!question && canEdit && isOpen && (!isPart || isFromHere);
  const isAsked = isWanted && count === 0;

  const wasAsked = useRef(false);
  useEffect(() => {
    // Somebody else said the next step while it was asked here.
    if (isWanted && wasAsked.current && count) questions.answered(id);
    wasAsked.current = isAsked;
  }, [questions, id, isWanted, isAsked, count]);

  /** The one that waited when the page opened. */
  const [first] = useState(question?.by);
  const ask = useEffectEvent(() => {
    if (!isFromHere && question?.by !== first) return;
    const at = document.activeElement;
    const isIdle =
      isFree() ||
      !!at?.matches("[data-peek]") ||
      (!!at?.matches("button, [data-task]") && !!box.current?.contains(at));
    if (isIdle && !hasWindow(isInPeek)) line.current?.focus();
  });
  useEffect(() => {
    if (isAsked && !isCovered) ask();
  }, [isAsked, isCovered]);
  return { isAsked, answered: () => questions.answered(id) };
}
