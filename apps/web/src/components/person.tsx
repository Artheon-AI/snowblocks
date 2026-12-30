import type { components } from "@snowblocks/api-client";

import { Picture } from "@/components/picture";
import { cn } from "@/lib/utils";

/** Somebody as an answer of the instance names them. */
export type Person = components["schemas"]["Person"];
/** The same with the ID of their photo, where it says that too. */
export type Pictured = Person & { photo?: string | null };

/** Everybody whom a page knows, by their username. */
export type People = ReadonlyMap<string, Person>;

/** What people read of somebody. */
type Read = { name: string; username?: string | undefined };
const inWords = ({ name, username }: Read) => (username ? `${name} (${username})` : name);

/**
 * Two people can have the same name, and someone can call themself like another person. So where
 * it matters who gets in, a name that says something else than the username never stands without it.
 */
const withUsername = ({ name, username }: Person): Read =>
  name.toLowerCase() === username.toLowerCase() ? { name } : { name, username };

/** Two names that look the same are the same. */
const plain = (name: string) =>
  name
    .normalize("NFKC")
    .replace(/\p{Default_Ignorable_Code_Point}/gu, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
const firstOf = (name: string) => name.trim().split(/\s+/)[0]!;
/**
 * On everything about records a name stands alone, and the username joins it only if another one
 * of these people has the same name. Where there is little room the first name is enough, unless
 * two have the same.
 */
function among(people: People, person: Person, isShort: boolean): Read {
  // An older answer can have another name than they have now.
  const now = people.get(person.username) ?? person;
  const others = [...people.values()].filter(({ username }) => username !== now.username);
  const isShared = (part: (name: string) => string) =>
    others.some(({ name }) => plain(part(name)) === plain(part(now.name)));
  if (isShared((name) => name)) return withUsername(now);
  return { name: isShort && !isShared(firstOf) ? firstOf(now.name) : now.name };
}

/** Somebody in a sentence, or in the name of a control. */
export const called = (person: Person) => inWords(withUsername(person));
/** The same in a sentence about records. */
export const calledAmong = (people: People, person: Person, isShort = false) =>
  inWords(among(people, person, isShort));

/** Somebody on a line of their own. A long name gives way, and the username stays readable. */
export function PersonName({
  person,
  people,
  isShort = false,
  inBrackets = false,
  className,
}: {
  person: Person;
  /** On something about records: everybody from whom they have to be told apart. */
  people?: People;
  /** There is little room. */
  isShort?: boolean;
  /** The username stands behind the name as in a sentence. */
  inBrackets?: boolean;
  className?: string;
}) {
  const { name, username } = people ? among(people, person, isShort) : withUsername(person);
  return (
    <span
      title={people ? calledAmong(people, person) : called(person)}
      className={cn("inline-flex max-w-full min-w-0 items-baseline gap-[0.45em]", className)}
    >
      {/* A name can be written from right to left, and what stands beside it is not. */}
      <bdi className="min-w-0 truncate">{name}</bdi>
      {username && (
        <>
          {" "}
          <span className="max-w-3/5 shrink-0 truncate font-normal text-text-2">
            {inBrackets ? `(${username})` : username}
          </span>
        </>
      )}
    </span>
  );
}

const letters = new Intl.Segmenter();

/** Stands for somebody where there is little room. Their name is always beside it or in a label. */
export function PersonPicture({ person, className }: { person: Pictured; className?: string }) {
  const [first] = letters.segment(person.name);
  return (
    <Picture
      id={person.photo}
      className={cn("size-7 rounded-full text-xs font-medium uppercase", className)}
      plain="bg-(--wash-press)"
    >
      {first?.segment}
    </Picture>
  );
}
