// Runs the two built programs the way people and agents do: from a shell, with or without a terminal.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync } from "node:fs";
import { createServer, type RequestListener } from "node:http";
import path from "node:path";

import { checkout } from "./seed.mts";
import { names, namesItsPlace } from "./suggestions.mts";
import { debugDir, workspacePassword } from "./support.mts";
import type { Postgres } from "../../../scripts/postgres.ts";

export type Problem = {
  outcome: "refused" | "not_run" | "unknown";
  error: string;
  message: string;
  status?: number;
  command: string | null;
  /** Only from our program. */
  as?: string | null;
  next: string;
  next_command?: string;
  repeat?: string;
  /** What a name could have meant. */
  choices?: { id: string; name: string; about: string }[];
};
type Env = Record<string, string | undefined>;
type How = {
  /** The instance that the settings around the program name, or "" for none. */
  url?: string;
  cwd?: string;
  /** What else is set, or not set, around it. */
  env?: Env;
  /** All of its input, or null for none at all. Without it the input stays open and nothing comes. */
  input?: string | null;
  program?: string;
  /** Hears everything so far, before the program ends. */
  onOutput?: (output: string) => void;
  onNote?: (notes: string) => void;
  /** What someone types, each once the text before it was shown. Enter follows, except on Ctrl. */
  types?: [after: string, line: string][];
};

/** The program with what development adds, and the one that people install. */
export const ours = path.join(debugDir, "snowblocks-dev");
export const released = path.join(debugDir, "snowblocks");

/** Shown in a terminal once the command there is over, with its exit code after it. */
const ended = "\u001e";

/** A command line that a shell takes as these arguments. */
const quoted = (args: string[]) =>
  args.map((arg) => `'${arg.replaceAll("'", String.raw`'\''`)}'`).join(" ");

/** Runs programs in a checkout with this database, against the instance at `address`. */
export function shell(database: Postgres, address: string) {
  const own = checkout(database);
  const elsewhere = path.join(database.socket, "elsewhere");
  mkdirSync(elsewhere);
  /** No program may ever show one of these. */
  const secrets = [workspacePassword];

  /** Its exit code, what it answered and what it told people. */
  async function run(args: string[], how: How = {}) {
    const { url = address, input, program = ours, onOutput, onNote, types = [] } = how;
    const { cwd = program === released ? elsewhere : own, env } = how;
    const lines = [...types];
    const child = spawn(program, args, {
      cwd,
      // Never the settings of whoever runs this.
      env: {
        ...process.env,
        SNOWBLOCKS_API_URL: url,
        SNOWBLOCKS_ON: program === released ? url : undefined,
        SNOWBLOCKS_WORKSPACE: undefined,
        SNOWBLOCKS_CONFIG_DIR: path.join(elsewhere, "settings"),
        SNOWBLOCKS_KEYCHAIN: "off",
        ...env,
      },
      stdio: [input === null ? "ignore" : "pipe", "pipe", "pipe"],
      timeout: 40_000,
      // The script of Linux ignores a polite end.
      killSignal: "SIGKILL",
    });
    if (typeof input === "string") child.stdin?.end(input);
    let [output, notes] = ["", ""];
    child.stdout!.setEncoding("utf8").on("data", (text: string) => {
      output += text;
      onOutput?.(output);
      if (output.includes(ended)) child.stdin?.end();
      if (!lines[0] || !output.includes(lines[0][0])) return;
      const [, line] = lines.shift()!;
      child.stdin!.write(line.at(-1)! < " " ? line : line + "\n");
    });
    child.stderr!.setEncoding("utf8").on("data", (text: string) => {
      notes += text;
      onNote?.(notes);
    });
    const [code] = (await once(child, "exit")) as [number | null];
    // A program that waits for input would only end once nothing can come any more.
    child.stdin?.destroy();
    if (!child.stdout!.readableEnded) await once(child.stdout!, "end");
    if (!child.stderr!.readableEnded) await once(child.stderr!, "end");
    for (const secret of secrets) assert(!(output + notes).includes(secret), "It shows a secret");
    namesItsPlace(output);
    return { code, output, notes };
  }

  /** As someone would paste it into a shell. */
  const paste = (command: string) =>
    run(["-c", command.replace("just snowblocks", `'${ours}'`)], { input: "", program: "sh" });

  /**
   * The same in a terminal of 80 columns, where answers and notes arrive together. `after` is shell
   * for what follows in it, also when the program was stopped with Ctrl-C. With `jobs` Ctrl-Z puts
   * it aside, as in the shell of a person.
   */
  async function inTerminal(
    args: string[],
    {
      colour = false,
      program: inside = ours,
      types,
      after,
      jobs = false,
      ...how
    }: How & { colour?: boolean; after?: string; jobs?: boolean } = {},
  ) {
    const look = colour ? "NO_COLOR= " : "NO_COLOR=1 ";
    const command = `TERM=xterm-256color ${look}${quoted([inside, ...args])}`;
    // The script of Linux never ends while its input is open, and forgets the exit code once it is
    // closed. So the shell inside says both.
    const line =
      `stty cols 80 rows 50; ${after ? `trap : INT; ${command}; ${after}` : command}\n` +
      String.raw`code=$?; printf '\036%s' "$code"; exit "$code"`;
    const around = jobs ? ["bash", "--norc", "--noprofile", "-ic", line] : ["sh", "-c", line];
    const typescript =
      process.platform === "darwin"
        ? ["-q", "/dev/null", ...around]
        : ["-qec", quoted(around), "/dev/null"];
    const at = {
      ...how,
      ...(inside === released && { cwd: how.cwd ?? elsewhere }),
      env: { ...(inside === released && { SNOWBLOCKS_ON: how.url ?? address }), ...how.env },
    };
    // Our end is a socket, which the script of macOS does not read, so cat turns it into a pipe.
    const { code, output } = await (types
      ? run(["-c", `exec script ${quoted(typescript)} < <(cat)`], { types, program: "bash", ...at })
      : run(typescript, { input: null, program: "script", ...at }));
    const [shown = "", said] = output.split(ended);
    // Some systems show the end of the input as ^D and take it back.
    const text = shown.replaceAll("\r\n", "\n").replace(/^\^D[\b]+/, "");
    // The same for what a person reads, with what was typed or set.
    const chosen = (option: string, variable: string) =>
      args.includes(option) ? args[args.indexOf(option) + 1] : (at.env as Env)[variable];
    const instance = chosen("--on", "SNOWBLOCKS_ON");
    const commands = text.replaceAll(/ \\\n +/g, " ").match(/^ +(Next: )?(just )?snowblocks .*/gm);
    names(commands?.join("\n") ?? "", instance, chosen("-w", "SNOWBLOCKS_WORKSPACE") && " -w ");
    // The same name can be at another instance too.
    const [question] = /[^]*(?= to go ahead\.)/.exec(text.replaceAll(/\s+/g, " ")) ?? [];
    const host = (instance || (how.url ?? address)).replace("http://", "");
    assert(!question || /\b(In|At) /.test(question), `It does not say where: ${text}`);
    assert(!question || question.includes(host), `It does not say where: ${text}`);
    return { code: said ? Number.parseInt(said, 10) : code, text };
  }

  return { run, paste, inTerminal, secrets, own, elsewhere };
}

/** Stands where an instance is expected and does with each request what the check needs. */
export async function stand(answer: (...request: Parameters<RequestListener>) => unknown) {
  const server = createServer((request, response) => void answer(request, response)).listen(
    0,
    "127.0.0.1",
  );
  await once(server, "listening");
  const address = server.address();
  assert(address && typeof address !== "string");
  return {
    url: `http://127.0.0.1:${address.port}`,
    /** Every answer that is on its way breaks off, as when an instance stops. */
    cut: () => server.closeAllConnections(),
    async close() {
      server.close();
      server.closeAllConnections();
      await once(server, "close");
    },
  };
}

/**
 * Stands between a program and the instance. `answer` may lose or change what comes back, and what
 * does not arrive is lost on its way there.
 */
export const between = (
  instance: string,
  answer: (path: string, text: string) => string | undefined,
  arrives: (path: string) => boolean = () => true,
) =>
  stand(async (request, response) => {
    const body = Buffer.concat(await request.toArray());
    if (!arrives(request.url!)) return void response.destroy();
    const headers = { "content-type": "application/json", cookie: request.headers.cookie ?? "" };
    const reads = request.method === "GET";
    const real = await fetch(instance + request.url, {
      method: request.method!,
      headers,
      ...(!reads && { body }),
    });
    const text = answer(request.url!, await real.text());
    if (text === undefined) return void response.destroy();
    const { "content-length": _, ...rest } = Object.fromEntries(real.headers);
    response.writeHead(real.status, rest);
    response.end(text);
  });
