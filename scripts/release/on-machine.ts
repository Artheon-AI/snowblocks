import assert from "node:assert/strict";

import type { Machine, User } from "./machine.ts";

// What every check on a machine uses.

export type Place = { machine: Machine; from: (place: string) => string };

export const installed = '"$HOME/.local/bin/snowblocks"';

/** The line that people copy, from one of the places. */
export const line = (from: Place["from"], place: string) => {
  const address = `${from(place)}/latest/download/install.sh`;
  return `get() { if command -v curl >/dev/null; then curl -fsSL "$1"; else wget -qO- "$1"; fi; }
    export SNOWBLOCKS_RELEASES=${from(place)}; get ${address} | sh`;
};

export async function done(machine: Machine, script: string, user?: User) {
  const { status, output } = await machine.run(script, user);
  assert.equal(status, 0, `${machine.name}: ${script}\n${output}`);
  return output.trim();
}
/** The same as the administrator. */
export async function ruled(machine: Machine, script: string) {
  const { status, output } = await machine.root(script);
  assert.equal(status, 0, `${machine.name}: ${script}\n${output}`);
  return output.trim();
}
