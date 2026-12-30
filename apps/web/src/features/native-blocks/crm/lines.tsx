import {
  createContext,
  use,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
  type ReactNode,
} from "react";

import { useTell } from "@/features/records/messages";
import { invalid } from "@/features/records/refused";
import type { RecordKind } from "@/lib/place";
import { textOf } from "@/sync/records/columns";
import { emptyLine, type Line, type Sent } from "@/sync/records/lines";
import type { RecordsOfPage } from "@/sync/records/records";

type Lines = {
  of: (kind: RecordKind) => Line;
  type: (kind: RecordKind, text: string) => void;
  save: (it: Sent) => Promise<void>;
  drop: (it: Sent) => void;
  /** The line is on screen until the answer is called. */
  show: (kind: RecordKind) => () => void;
};
const InLines = createContext<Lines | null>(null);
/** The line that adds one of this kind, wherever somebody went in between. */
export function useLine(kind: RecordKind) {
  const lines = use(InLines);
  if (!lines) throw new Error("This is only inside of KeepsLines");
  const { show } = lines;
  useEffect(() => show(kind), [show, kind]);
  return {
    ...lines.of(kind),
    setText: (text: string) => lines.type(kind, text),
    save: lines.save,
    drop: lines.drop,
  };
}

/** So long the table has to show a new one, before somebody hears that it was added. */
const SOON = 2_500;
/** Whether somebody sees the row of a new one, as soon as the table can have it. */
async function comesInSight(id: string) {
  const end = Date.now() + SOON;
  while (Date.now() < end) {
    const row = document.querySelector(`[data-row="${id}"], [id="line-${id}"]`);
    if (row) {
      const { top, bottom } = row.getBoundingClientRect();
      const around = row.closest('[role="grid"]')?.getBoundingClientRect();
      return bottom > (around?.top ?? 0) && top < (around?.bottom ?? innerHeight);
    }
    await new Promise((go) => setTimeout(go, 100));
  }
  return false;
}

const nobody: Partial<Record<string, Line>> = {};
const none = () => nobody;
const never = () => () => {};

/**
 * Keeps what somebody typed under a table, and what was not added from there, while they look at
 * something else.
 */
export function KeepsLines({
  records,
  children,
}: {
  /** Missing until this membership has its records. Another one starts with nothing. */
  records: RecordsOfPage | undefined;
  children: ReactNode;
}) {
  const say = useTell();
  const lined = records?.lines;
  const all = useSyncExternalStore(lined?.watch ?? never, lined?.all ?? none);
  const shown = useRef(new Set<RecordKind>());
  const latest = useRef(say);
  useEffect(() => void (latest.current = say));
  const show = useCallback((kind: RecordKind) => {
    shown.current.add(kind);
    return () => void shown.current.delete(kind);
  }, []);
  const lines = useMemo(() => {
    const change = (kind: RecordKind, next: (line: Line) => Partial<Line>) =>
      records?.lines.change(kind, next);
    const kindOf = (it: Sent) => it.one.kind as RecordKind;
    const put = (it: Sent) =>
      change(kindOf(it), ({ sent }) => {
        const isThere = sent.some(({ operation }) => operation === it.operation);
        return {
          sent: isThere
            ? sent.map((one) => (one.operation === it.operation ? it : one))
            : [...sent, it],
        };
      });
    const drop = ({ operation, ...it }: Sent) =>
      change(kindOf({ operation, ...it }), ({ sent }) => ({
        sent: sent.filter((one) => one.operation !== operation),
      }));
    async function save(it: Sent) {
      const { kind, id } = it.one;
      const sent = { ...it, problem: undefined, has: undefined, isUnknown: false };
      /** Whoever is elsewhere hears of it all the same, and finds it here. */
      function fail(problem: string, why: Partial<Sent> = {}) {
        put({ ...sent, problem, ...why });
        if (shown.current.has(kindOf(it))) return;
        latest.current(
          why.isUnknown
            ? `Could not confirm that ${it.called} was added.`
            : `${it.called} was not added. ${problem}`,
        );
      }
      if (!records) return;
      put(sent);
      const result = await records.add(it.operation, [it.one], {
        ...(it.says ? { says: it.says } : { isSeen: () => comesInSight(id) }),
      });
      if (!result) return fail("Could not confirm that this was saved.", { isUnknown: true });
      if ("also" in result) return drop(it);
      const [problem] = result.problems;
      const field = records.fields(kind)?.find((of) => of.field === problem?.field);
      if (problem?.reason === "taken")
        return fail("Already here.", { has: problem.has ?? undefined });
      if (problem?.field === "name") return fail("This name is too long.");
      fail(
        field
          ? invalid(field, textOf(problem?.want))
          : "This was not accepted. Check your access and try again.",
      );
    }
    return { change, save, drop };
  }, [records]);
  const value = useMemo<Lines>(
    () => ({
      ...lines,
      show,
      of: (kind) => all[kind] ?? emptyLine,
      type: (kind, text) => lines.change(kind, () => ({ text })),
    }),
    [lines, show, all],
  );
  return <InLines value={value}>{children}</InLines>;
}
