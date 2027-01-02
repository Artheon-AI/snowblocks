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
import { invalid, onlyReads } from "@/features/records/refused";
import { textOf } from "@/sync/records/columns";
import { emptyLine, type Line, type Sent } from "@/sync/records/lines";
import type { RecordsOfPage } from "@/sync/records/records";

type Lines = {
  of: (name: string) => Line;
  type: (name: string, text: string, form?: unknown) => void;
  save: (it: Sent) => Promise<void>;
  drop: (it: Sent) => void;
  /** The line is on screen until the answer is called. */
  show: (name: string) => () => void;
};
const InLines = createContext<Lines | null>(null);
/**
 * The line that adds one, wherever somebody went in between. It is called like the kind, or has a
 * name of its own where there are several for one kind.
 */
export function useLine(name: string) {
  const lines = use(InLines);
  if (!lines) throw new Error("This is only inside of KeepsLines");
  const { show } = lines;
  useEffect(() => show(name), [show, name]);
  return {
    ...lines.of(name),
    setText: (text: string, form?: unknown) => lines.type(name, text, form),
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
  const shown = useRef(new Set<string>());
  const latest = useRef(say);
  useEffect(() => void (latest.current = say));
  const show = useCallback((name: string) => {
    shown.current.add(name);
    return () => void shown.current.delete(name);
  }, []);
  const lines = useMemo(() => {
    const change = (name: string, next: (line: Line) => Partial<Line>) =>
      records?.lines.change(name, next);
    const lineOf = (it: Sent) => it.from ?? it.one.kind;
    const put = (it: Sent) =>
      change(lineOf(it), ({ sent }) => {
        const isThere = sent.some(({ operation }) => operation === it.operation);
        return {
          sent: isThere
            ? sent.map((one) => (one.operation === it.operation ? it : one))
            : [...sent, it],
        };
      });
    const drop = ({ operation, ...it }: Sent) =>
      change(lineOf({ operation, ...it }), ({ sent }) => ({
        sent: sent.filter((one) => one.operation !== operation),
      }));
    async function save(given: Sent) {
      let it = given;
      const { kind, id } = it.one;
      let sent = { ...it, problem: undefined, has: undefined, isUnknown: false };
      /** Whoever is elsewhere hears of it all the same, and finds it here. */
      function fail(problem: string, why: Partial<Sent> = {}) {
        put({ ...sent, problem, ...why });
        if (shown.current.has(lineOf(it))) return;
        latest.current(
          why.isUnknown
            ? `Could not confirm that ${it.called} was added.`
            : `${it.called} was not added. ${problem}`,
        );
      }
      if (!records) return;
      put(sent);
      if (it.ready) {
        const one = await it.ready();
        if (!one) return fail("Could not find out what it is about.");
        it = { ...it, one, ready: undefined };
        sent = { ...sent, one, ready: undefined };
      }
      const result = await records.add(it.operation, [it.one], {
        ...(it.says
          ? { says: it.says }
          : { isSeen: () => (kind === "task" ? Promise.resolve(true) : comesInSight(id)) }),
      });
      if (!result) return fail("Could not confirm that this was saved.", { isUnknown: true });
      if ("also" in result) return drop(it);
      const [problem] = result.problems;
      const field = records.fields(kind)?.find((of) => of.field === problem?.field);
      if (problem?.reason === "taken")
        return fail("Already here.", { has: problem.has ?? undefined });
      if (problem?.field === "name") return fail("This name is too long.");
      if (problem?.reason === "only_reads") return fail(onlyReads);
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
      of: (name) => all[name] ?? emptyLine,
      type: (name, text, form) => lines.change(name, () => ({ text, form })),
    }),
    [lines, show, all],
  );
  return <InLines value={value}>{children}</InLines>;
}
