import { apps, jobs } from "@catalog/apps.json";

/** The part of an address that differs for each customer. */
export type Ask = {
  /** What the vendor calls it. */
  label: string;
  placeholder: string;
  /** What follows it in the address. */
  after: string;
  hint: string;
  /** People also run the app on a server of their own, which has any address. */
  hosted?: boolean | undefined;
};
/** A ready-made app that a block can stand for, see catalog/README.md. */
export type App = {
  id: string;
  name: string;
  /** What fits under a logo. */
  short?: string | undefined;
  job: string;
  about: string;
  /** Other names that people search for. */
  also?: string[] | undefined;
  /** Missing if a part of it has to be asked for. */
  address?: string | undefined;
  ask?: Ask | undefined;
  /** The file of its logo, and how much of its plate that takes, so that all look one size. */
  logo: string;
  fit: number;
  offered: boolean;
};
const all: App[] = apps;
const known = new Map(all.map((app) => [app.id, app]));
const files = import.meta.glob<string>("../../../../../catalog/logos/*", {
  eager: true,
  query: "?url",
  import: "default",
});

/** Those that can be added, in the order in which people see them. */
export const offered = all.filter((app) => app.offered);
/** Also one that is no longer offered. None for an app that only a newer version knows. */
export const appOf = (id: string | null | undefined) => (id ? known.get(id) : undefined);
export const logoOf = (app: App) => files[`../../../../../catalog/logos/${app.logo}`];

/** Whether all these words are in the text. The command line searches in the same way. */
export function hasWords(text: string, words: string) {
  const within = text.toLowerCase();
  return words
    .toLowerCase()
    .split(/\s+/)
    .every((word) => within.includes(word));
}
/** Whether an app has all these words in its names, its job or what it does. */
export function answersTo({ name, short = "", also = [], job, about }: App, words: string) {
  const does = jobs.find(({ id }) => id === job)?.name ?? "";
  return hasWords([name, about, short, ...also, does].join(" "), words);
}

/**
 * The whole address from the part that someone typed. They may as well have pasted all of it, so
 * what stands around the part is dropped first. Any other whole address has no such part.
 */
export function addressFrom({ after }: Ask, typed: string) {
  const host = (address: string) => address.split("/")[0]!;
  const whole = typed.trim().toLowerCase();
  const part = host(whole.replace(/^.*?:\/\//, ""));
  const end = host(after);
  const theirs = part.endsWith(end);
  // The whole address of something else, such as a server of their own.
  if (whole.includes("://") && !theirs) return undefined;
  const own = theirs ? part.slice(0, -end.length) : part;
  return /^[a-z\d]([a-z\d-]*[a-z\d])?$/.test(own) ? `https://${own}${after}` : undefined;
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
export const isTaken = (name: string, names: string[]) => names.some((one) => same(one, name));
/** Its own name, or the first with a number that nothing else has, such as Notion 2. */
export function nextName({ name }: App, names: string[]) {
  let next = name;
  for (let n = 2; isTaken(next, names); n++) next = `${name} ${String(n)}`;
  return next;
}
