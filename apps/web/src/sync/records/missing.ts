import type { Field, Query } from "./types";

/** What a condition asks for that is not there, and in which field. */
export type Missing = {
  field: string;
  /**
   * The field itself, every option that it asks for, or an amount that can be compared. That one
   * can be in another currency than the workspace has now.
   */
  what: "field" | "option" | "amount";
};

/**
 * What a question asks for that is not there. Such a question has no answer: without the condition
 * there would be more records than somebody asked for. As long as nobody knows the fields, the
 * server says it, which refuses such a question.
 */
export function missingIn({ where = [], any = [] }: Query, fields: Field[] | undefined): Missing[] {
  if (!fields) return [];
  const there = new Set(["name"]);
  for (const { field, parts = [] } of fields)
    [field, ...parts.map((part) => part.field)].forEach((name) => there.add(name));
  return [...where, ...any].flatMap(({ field, is, value }): Missing[] => {
    if (!there.has(field)) return [{ field, what: "field" }];
    if (Array.isArray(value) && !value.length) return [{ field, what: "option" }];
    const isAmount = is === "more_than" || is === "less_than";
    return isAmount && Number.isNaN(Number(value)) ? [{ field, what: "amount" }] : [];
  });
}

/**
 * Keeps one question from being asked while something of it is missing. Every list, board and
 * search has one, and shows `instead` then, whatever it knows from before.
 */
export function createGate<Shown>(
  find: () => Missing[],
  instead: (missing: Missing[]) => Shown,
  /** Something else is missing now, or nothing any more. */
  turned: (isOpen: boolean) => void,
) {
  let missing = find();
  let shown = missing.length ? instead(missing) : undefined;
  return {
    isOpen: () => !shown,
    /** What to show in place of an answer, as the same object while it is the same. */
    shown: () => shown,
    /** The fields can be others now. */
    look: () => {
      const next = find();
      if (JSON.stringify(next) === JSON.stringify(missing)) return;
      missing = next;
      shown = next.length ? instead(next) : undefined;
      turned(!shown);
    },
  };
}
