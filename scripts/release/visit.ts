import assert from "node:assert/strict";

import { address } from "./internet.ts";
import type { Machine } from "./machine.ts";
import { ruled } from "./on-machine.ts";

// How people meet a server that was set up on a machine: over the internet and in its terminal.

export const origin = `https://${address}`;
export const password = "quiet harbour lantern 9";

/** Somebody elsewhere on the internet, with whatever this machine has. */
export async function visit(
  machine: Machine,
  path: string,
  { body, cookie = "" }: { body?: object; cookie?: string } = {},
) {
  const headers = ["content-type: application/json", `origin: ${origin}`, `cookie: ${cookie}`];
  const all = headers.map((one) => `--header '${one}'`).join(" ");
  const output = await ruled(
    machine,
    `cat >/run/body <<'END'
${body ? JSON.stringify(body) : ""}
END
    visit="ip netns exec internet"
    if command -v curl >/dev/null; then
      $visit curl -sSi --max-time 20 ${all} ${body ? "--data-binary @/run/body" : ""} ${origin}${path}
    else
      $visit wget -qSO- --timeout=20 --tries=1 --content-on-error ${all} \\
        ${body ? "--post-file /run/body" : ""} ${origin}${path} 2>&1 || [ $? = 8 ]
    fi; rm /run/body`,
  );
  return {
    status: Number(/HTTP\/[\d.]+ (\d+)/.exec(output)?.[1]),
    cookie: /^\s*set-cookie: ([^;]+)/im.exec(output)?.[1] ?? "",
    text: output,
    json: () => JSON.parse(output.split("\n").at(-1)!) as Record<string, unknown>,
  };
}

export type Account = { instance_id: string; username: string; password: string };
export async function signIn(machine: Machine, account: Account) {
  const signedIn = await visit(machine, "/api/sign-in", { body: account });
  assert(signedIn.status >= 200 && signedIn.status < 300, signedIn.text);
  assert(signedIn.cookie, "It gave no session");
  return signedIn;
}

/** Until this is true. */
export const until = (condition: string) =>
  `tries=0; until ${condition}; do tries=$((tries + 1)); [ $tries -lt 150 ] || exit 1; sleep 0.2; done`;

/** The dialog, word by word, without its colours and with its lines as people see them. */
export function shown(output: string) {
  const lines = output.split("\n").map((one) => {
    // What was replaced is gone.
    const last = one.split("\r\u001b[K").at(-1)!;
    return Bun.stripANSI(last).replaceAll("\r", "").trimEnd();
  });
  return lines.join("\n");
}
