import { present } from "./columns";
import { isSeveral } from "./reading";
import type { Field, Option, Query, Requests } from "./types";

/** The field of a kind whose records have one of the options, or the part of a link that does. */
export type Place = { kind: string; field: string };
/** How many records have each option, by its ID. One that nobody has can be missing. */
export type Uses = Record<string, number>;
/** So many options are asked about at once, where each is a question of its own. */
const AT_ONCE = 6;

/** What the records of this kind choose from in this field. */
export function choiceIn(fields: Field[] | undefined, { field }: Pick<Place, "field">) {
  for (const one of fields ?? []) {
    const is = one.field === field ? one : one.parts?.find((part) => part.field === field);
    if (is?.type === "choice") return { options: is.options, isOne: is === one && !isSeveral(one) };
  }
  return undefined;
}

const having = ({ kind, field }: Place, id: string): Query => ({
  ...{ kind, where: [{ field, is: "is", value: id }], count_only: true },
});

/** Count them. Those in the trash are not among them. */
export async function countUses(
  ask: Requests["list"],
  place: Place,
  choice: { options: Option[]; isOne: boolean },
): Promise<Uses | null | undefined> {
  const uses: Uses = {};
  if (choice.isOne) {
    let cursor: string | undefined;
    do {
      const answer = await ask({ kind: place.kind, group: place.field }, cursor);
      if (!answer) return answer;
      for (const { value, count } of answer.groups ?? [])
        if (typeof value === "string") uses[value] = count;
      cursor = answer.next ?? undefined;
    } while (cursor);
    return uses;
  }
  // A record with several of them would be in several groups, so each is counted by itself.
  const left = present(choice.options).map(({ id }) => id);
  let failed: null | undefined | false = false;
  const next = async () => {
    for (let id = left.pop(); id && failed === false; id = left.pop()) {
      const answer = await ask(having(place, id));
      if (answer) uses[id] = answer.count;
      else failed = answer;
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, next));
  return failed === false ? uses : failed;
}

/** How many records have this one now, and how many of them are in the trash. */
export async function usesOf(ask: Requests["list"], place: Place, id: string) {
  const query = having(place, id);
  const [there, trashed] = await Promise.all([ask(query), ask({ ...query, trash: true })]);
  return there && trashed
    ? { records: there.count + trashed.count, trashed: trashed.count }
    : undefined;
}
