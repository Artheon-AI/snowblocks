import type { components } from "@snowblocks/api-client";

import { cn } from "@/lib/utils";

/** Somebody as an answer of the instance names them. */
export type Person = components["schemas"]["Person"];

/**
 * Two people can have the same name, and someone can call themself like another person. So a name
 * that says something else than the username never stands without it.
 */
const isNamed = ({ name, username }: Person) => name.toLowerCase() !== username.toLowerCase();

/** Somebody in a sentence, or in the name of a control. */
export const called = (person: Person) =>
  isNamed(person) ? `${person.name} (${person.username})` : person.name;

/** Somebody on a line of their own. A long name gives way, and the username stays readable. */
export function PersonName({ person, className }: { person: Person; className?: string }) {
  return (
    <span
      title={called(person)}
      className={cn("inline-flex max-w-full min-w-0 items-baseline gap-[0.45em]", className)}
    >
      {/* A name can be written from right to left, and what stands beside it is not. */}
      <bdi className="min-w-0 truncate">{person.name}</bdi>
      {isNamed(person) && (
        <>
          {" "}
          <span className="max-w-3/5 shrink-0 truncate font-normal text-text-2">
            {person.username}
          </span>
        </>
      )}
    </span>
  );
}

const letters = new Intl.Segmenter();

/** Stands for somebody where there is little room. Their name is always beside it or in a label. */
export function PersonPicture({ person, className }: { person: Person; className?: string }) {
  const [first] = letters.segment(person.name);
  return (
    <span
      aria-hidden
      className={cn(
        "grid size-7 shrink-0 place-items-center overflow-hidden rounded-full bg-(--wash-press) text-xs font-medium uppercase",
        className,
      )}
    >
      {first?.segment}
    </span>
  );
}
