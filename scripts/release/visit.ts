import assert from "node:assert/strict";

import { LEVEL } from "../../packages/api-client/src/index.ts";
import { address } from "./internet.ts";
import type { Machine, Said } from "./machine.ts";

// How people meet a server that was set up on a machine: from elsewhere and in its terminal.

export const origin = `https://${address}`;
export const password = "quiet harbour lantern 9";

/** From where people open it, and what they type there. */
export type Way = {
  origin: string;
  /** What runs a program where they are, such as another network. Nothing if that is here. */
  through: string;
  /** What `curl` or `wget` need to find it. */
  options?: string;
  run: (script: string) => Promise<Said>;
  /** A folder to write to. */
  work: string;
};
const ways = new WeakMap<Machine, Way>();
/** From now on people come this way to this machine. Until then they come over the internet. */
export const comeBy = (machine: Machine, way: Way) => void ways.set(machine, way);
export const wayTo = (machine: Machine): Way =>
  ways.get(machine) ?? {
    origin,
    through: "ip netns exec internet",
    run: machine.root,
    work: "/run",
  };

/** Somebody elsewhere, with whatever this machine has. */
export async function visit(
  machine: Machine,
  path: string,
  {
    body,
    cookie = "",
    options = "",
    upload,
  }: { body?: object; cookie?: string; options?: string; upload?: object } = {},
) {
  const way = wayTo(machine);
  const file = `${way.work}/body`;
  const type = upload ? "application/octet-stream" : "application/json";
  const headers = [`content-type: ${type}`, `origin: ${way.origin}`, `cookie: ${cookie}`];
  if (upload) headers.push(`snowblocks-workspace: ${JSON.stringify(upload)}`);
  // As a page that came from this version.
  headers.push(...Object.entries(LEVEL).map(([name, value]) => `${name}: ${value}`));
  const all = headers.map((one) => `--header '${one}'`).join(" ");
  const { status, output } = await way.run(
    `cat >${file} <<'END'
${body ? JSON.stringify(body) : ""}
END
    visit="${way.through}"
    if command -v curl >/dev/null; then
      $visit curl -sSi --max-time 20 ${way.options ?? ""} ${options} ${all} \\
        ${body ? `--data-binary @${file}` : ""} ${way.origin}${path}
    else
      $visit wget -qSO- --timeout=20 --tries=1 --content-on-error ${all} \\
        ${body ? `--post-file ${file}` : ""} ${way.origin}${path} 2>&1 ||
        case $? in 6 | 8) ;; *) false ;; esac # An answer that says no.
    fi; came=$?; rm ${file}; exit $came`,
  );
  assert.equal(status, 0, `${machine.name}: ${way.origin}${path}\n${output}`);
  return {
    status: Number(/HTTP\/[\d.]+ (\d+)/.exec(output)?.[1]),
    cookie: /^\s*set-cookie: ([^;]+)/im.exec(output)?.[1] ?? "",
    text: output,
    json: () => JSON.parse(output.trim().split("\n").at(-1)!) as Record<string, unknown>,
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
