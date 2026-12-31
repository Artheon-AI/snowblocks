import type { Mention } from "./format";

/** Today's name of somebody who is mentioned, or nothing if nobody has one for them any more. */
export type NameOf = (mention: Mention) => string | undefined;

export const nameIn = (nameOf: NameOf, mention: Mention) =>
  nameOf(mention) ?? `Removed ${mention.mention}`;
