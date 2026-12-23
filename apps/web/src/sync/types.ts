import type { components } from "@snowblocks/api-client";

export type Block = components["schemas"]["Block"];
export type Change = components["schemas"]["BlockChange"];
/** Why a change did not finish. After "unknown" it may have been saved. */
export type Problem = components["schemas"]["Failure"]["error"] | "unknown";
/** What a person can choose for a block. */
export type Details = Pick<Block, "name" | "destination" | "paint" | "glyph">;
export type Field = keyof Details;

/** For each field, the values there that are no news to the person. */
export type Seen = { [F in Field]?: readonly Details[F][] };
