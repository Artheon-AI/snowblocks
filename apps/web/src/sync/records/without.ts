import type { Hands } from "@/lib/hands";
import type { Transfers } from "@/sync/transfers/types";
import type { Writes } from "./types";
import type { KeptWritings } from "./written";

/** A page that nobody touches. */
export const noHands: Hands = { rest: () => true, areOff: () => true, isAway: () => false };
/** A page that keeps no texts and has no way for files, such as in a test. */
export const noWritings: KeptWritings & Writes = {
  ...{ set: () => "kept", delete: () => {}, watch: () => () => {} },
  ...{ takeDraft: () => undefined, restDraft: () => {} },
  write: () => Promise.resolve(undefined),
};

const nowhere = () => Promise.resolve({ problem: "lost" as const });
export const noTransfers: Transfers = { send: nowhere, fetch: nowhere, save: nowhere };
