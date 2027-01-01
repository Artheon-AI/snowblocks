import type { Mention } from "./format";

/** Today's name of somebody who is mentioned, or nothing if nobody has one for them any more. */
export type NameOf = (mention: Mention) => string | undefined;

/** Whether whoever is mentioned is in the trash. Without it nobody knows. */
export type InTrash = (mention: Mention) => boolean;

export const nameIn = (nameOf: NameOf, mention: Mention) =>
  nameOf(mention) ?? `Removed ${mention.mention}`;
