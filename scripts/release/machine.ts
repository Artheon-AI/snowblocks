import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import path from "node:path";

import { claim, identify, isAlive, processes } from "../postgres.ts";
import { ownSystem, type SystemName, systems } from "./pins.ts";

// Clean machines to try a release on: Linux servers in containers with systemd, and a folder of its
// own on a Mac. Whoever tests on one gets the same few ways to use it, whichever it is.

export type Said = { status: number | null; output: string };
export type Machine = {
  /** Such as debian-12, or mac. */
  name: string;
  system: SystemName;
  /** The name or address at which the machine reaches this computer. */
  host: string;
  /** A folder to work in, away from the home folder. */
  work: string;
  /** Run a shell script as an ordinary user, without a terminal. */
  run: (script: string) => Promise<Said>;
  /** The same in a terminal. These lines are typed. */
  terminal: (script: string, typed?: string) => Promise<Said>;
  /** The same as the administrator. A Mac refuses, because this one belongs to somebody. */
  root: (script: string) => Promise<Said>;
  /** Turn it off and on again. */
  restart: () => Promise<void>;
  close: () => void;
};

const linuxes = [
  { name: "debian-12", image: "debian:12-slim", gets: "curl" },
  { name: "debian-13", image: "debian:13-slim", gets: "wget" },
  { name: "ubuntu-24.04", image: "ubuntu:24.04", gets: "curl" },
  { name: "ubuntu-26.04", image: "ubuntu:26.04", gets: "wget" },
];
const mac = process.platform === "darwin";
export const machines = [...linuxes.map(({ name }) => name), ...(mac ? ["mac"] : [])];

/** Whatever it says, in the order it says it. It gets a minute, or as long as it is given. */
export function say(command: string, args: string[], input = "", env = process.env, minutes = 1) {
  return new Promise<Said>((resolve, reject) => {
    const child = spawn(command, args, { env, timeout: minutes * 60_000 });
    let output = "";
    for (const stream of [child.stdout, child.stderr])
      stream.on("data", (data: Buffer) => (output += data.toString()));
    child.once("error", reject);
    child.once("close", (status) => resolve({ status, output }));
    // Someone who types waits until they are asked.
    if (input) setTimeout(() => child.stdin.end(input), 1500);
    else child.stdin.end();
  });
}
const docker = (...args: string[]) =>
  execFileSync("docker", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

const label = "snowblocks.release.test";
/** A run that was killed leaves its machines. The next one removes them. */
function removeLeftOvers() {
  const running = processes();
  const listed = docker(
    "ps",
    "--all",
    "--filter",
    `label=${label}`,
    "--format",
    `{{.ID}} {{.Label "${label}"}}`,
  );
  for (const line of listed.split("\n").filter(Boolean)) {
    const [id = "", pid, ...started] = line.split(" ");
    if (!isAlive({ pid: Number(pid), started: started.join(" ") }, running))
      docker("rm", "--force", id);
  }
}

/** Where a container finds this computer. Nobody else can connect there. */
export const reachable = () =>
  mac
    ? { bind: "127.0.0.1", host: "host.docker.internal" }
    : ((address) => ({ bind: address, host: address }))(
        docker("network", "inspect", "bridge", "--format", "{{(index .IPAM.Config 0).Gateway}}"),
      );

async function container(name: string, system: SystemName): Promise<Machine> {
  const { image, gets } = linuxes.find((linux) => linux.name === name)!;
  const { platform } = systems[system] as { platform: string };
  const tag = `snowblocks-machine:${name}-${system}`;
  const built = await say(
    "docker",
    [
      ...["build", "--quiet", "--platform", platform, "--tag", tag, "--build-arg", `GETS=${gets}`],
      ...[
        "--build-arg",
        `SYSTEM=${image}`,
        "--file",
        "scripts/release/machine.Dockerfile",
        "scripts/release",
      ],
    ],
    "",
    process.env,
    5,
  );
  if (built.status !== 0) throw new Error(built.output);
  const self = identify(processes());
  if (!self) throw new Error("ps does not list this process.");
  const id = docker(
    ...["run", "--detach", "--rm", "--platform", platform, "--hostname", name.replace(".", "-")],
    // Systemd is made for a whole computer. This gives it what looks like one.
    ...["--privileged", "--cgroupns", "private", "--tmpfs", "/run", "--tmpfs", "/run/lock"],
    ...["--label", `${label}=${String(self.pid)} ${self.started}`, tag],
  );
  const as = (user: string, ...args: string[]) => [
    ...[
      "exec",
      "--interactive",
      "--user",
      user,
      "--workdir",
      user === "root" ? "/root" : `/home/${user}`,
    ],
    ...["--env", `HOME=${user === "root" ? "/root" : `/home/${user}`}`, id, ...args],
  ];
  const started = async () => {
    const { output } = await say("docker", as("root", "systemctl", "is-system-running", "--wait"));
    if (!/running|degraded/.test(output)) throw new Error(`${name} did not start: ${output}`);
  };
  const machine: Machine = {
    name,
    system,
    host: reachable().host,
    work: "/var/tmp/work",
    run: (script) => say("docker", as("person", "sh", "-c", script)),
    root: (script) => say("docker", as("root", "sh", "-c", script)),
    terminal: (script, typed) =>
      say(
        "docker",
        as("person", "script", "--quiet", "--return", "--command", script, "/dev/null"),
        typed,
      ),
    restart: async () => {
      docker("restart", id);
      await started();
    },
    close: () => void docker("rm", "--force", id),
  };
  try {
    await started();
    await machine.run("mkdir /var/tmp/work");
    return machine;
  } catch (error) {
    machine.close();
    throw error;
  }
}

/** Not another computer, but another home, and nothing in the environment that leads to the real one. */
function folder(): Machine {
  const top = mkdtempSync("/tmp/snowblocks-");
  // A run that is killed leaves it, and the next run of any suite removes it.
  claim(top);
  const home = path.join(top, "home");
  const work = path.join(top, "work");
  mkdirSync(home);
  mkdirSync(work);
  const env = {
    HOME: home,
    LANG: "en_US.UTF-8",
    PATH: "/usr/bin:/bin:/usr/sbin:/sbin",
    SHELL: "/bin/zsh",
    TERM: "xterm",
    TMPDIR: work,
    USER: "person",
  } as unknown as NodeJS.ProcessEnv;
  const at = (script: string) => ["-c", `cd "$HOME" && ${script}`];
  return {
    name: "mac",
    system: ownSystem(),
    host: "127.0.0.1",
    work,
    run: (script) => say("/bin/sh", at(script), "", env),
    // Its script takes what is typed from a pipe, but not from what Node.js connects.
    terminal: (script, typed) =>
      say(
        "/bin/sh",
        ["-c", 'cat | script -q /dev/null "$@"', "sh", "/bin/sh", ...at(script)],
        typed,
        env,
      ),
    root: () => Promise.reject(new Error("No test changes this Mac.")),
    restart: () => Promise.reject(new Error("No test restarts this Mac.")),
    close: () => rmSync(top, { recursive: true, force: true }),
  };
}

let clean = false;
export async function open(name: string, system = ownLinux()): Promise<Machine> {
  if (name === "mac") return folder();
  if (!clean) removeLeftOvers();
  clean = true;
  return container(name, system);
}
/** What containers run here without imitating another processor. */
export const ownLinux = (): SystemName => (mac ? "linux-arm64" : ownSystem());
