import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

import { claim, identify, isAlive, processes } from "../postgres.ts";
import { endLeftOvers, endServices, logIn, ownName } from "./launchd.ts";
import { ownSystem, type SystemName, systems } from "./pins.ts";

// Clean machines to try a release on: Linux servers in containers with systemd, and a folder of its
// own on a Mac. Whoever tests on one gets the same few ways to use it, whichever it is.

export type Said = { status: number | null; output: string };
/** The end of a question, and what is typed then. */
export type Answer = [string, string];
/**
 * A person may do nothing to the system. The owner may with a password, which is `owner`, and a
 * script without one. A Mac has only a person.
 */
export type User = "person" | "owner" | "script";
export type Machine = {
  /** Such as debian-12, mac or whole-mac. */
  name: string;
  system: SystemName;
  /** The name or address at which the machine reaches this computer. */
  host: string;
  /** A folder to work in, away from the home folder. */
  work: string;
  /** Run a shell script as an ordinary user, or as another one, without a terminal. */
  run: (script: string, user?: User) => Promise<Said>;
  /** The same in a terminal, where each question gets its answer. */
  terminal: (script: string, answers?: Answer[], user?: User) => Promise<Said>;
  /** The same as the administrator. A Mac refuses, unless it is thrown away afterwards. */
  root: (script: string) => Promise<Said>;
  /** Copy a file of this computer there, for the administrator. */
  put: (file: string, place: string) => void;
  /** Turn it off and on again. On a Mac, only the services of this run. */
  restart: () => Promise<void>;
  /** The same as if the power went. Nothing gets a moment to end. Not on a Mac. */
  cutPower: () => Promise<void>;
  close: () => void;
};

/** Nobody promises that Snowblocks runs here. */
export const tooOld = "ubuntu-22.04";
/** It has a Docker of its own, so nothing here touches that of this computer. */
export const withDocker = "docker";
const linuxes = [
  { name: "debian-12", image: "debian:12-slim", gets: "curl" },
  { name: "debian-13", image: "debian:13-slim", gets: "wget" },
  { name: "ubuntu-24.04", image: "ubuntu:24.04", gets: "curl" },
  { name: "ubuntu-26.04", image: "ubuntu:26.04", gets: "wget" },
  { name: tooOld, image: "ubuntu:22.04", gets: "curl" },
  // Whoever has Docker, with the oldest Compose that our file promises to work with.
  { name: withDocker, image: "debian:13-slim", gets: "curl docker-cli docker-compose docker.io" },
];
/**
 * A Mac on which everything belongs to the machine: accounts, services and folders. Only when named,
 * and only on a computer that GitHub makes for one job and throws away. Never on that of a person,
 * also not one that somebody lets GitHub use.
 */
export const wholeMac = "whole-mac";
const mac = process.platform === "darwin";
export const machines = [
  ...linuxes.map(({ name }) => name).filter((name) => name !== tooOld),
  ...(mac ? ["mac"] : []),
];

/** Whatever it says, in the order it says it. It gets a minute, or as long as it is given. */
export function say(command: string, args: string[], env = process.env, minutes = 1) {
  return new Promise<Said>((resolve, reject) => {
    const child = spawn(command, args, {
      env,
      stdio: ["ignore", "pipe", "pipe"],
      timeout: minutes * 60_000,
    });
    let output = "";
    for (const stream of [child.stdout, child.stderr])
      stream.on("data", (data: Buffer) => (output += data.toString()));
    child.once("error", reject);
    child.once("close", (status) => resolve({ status, output }));
  });
}
/** The same in a terminal, where a person waits for each question and types the answer. */
async function talk(command: string[], answers: Answer[], env = process.env): Promise<Said> {
  const waiting = [...answers];
  let output = "";
  let seen = 0;
  const child = Bun.spawn(command, {
    env,
    timeout: 180_000,
    terminal: {
      cols: 120,
      rows: 40,
      data(terminal, data) {
        output += Buffer.from(data).toString();
        const [question, answer] = waiting[0] ?? [];
        const at = question === undefined ? -1 : output.indexOf(question, seen);
        if (at < 0) return;
        waiting.shift();
        seen = output.length;
        terminal.write(`${answer!}\r`);
      },
    },
  });
  return { status: await child.exited, output };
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
      docker("rm", "--force", "--volumes", id);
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
    // Docker cannot keep its layers on the layers of another one. It goes with the machine.
    ...(name === withDocker ? ["--volume", "/var/lib/docker"] : []),
    ...["--label", `${label}=${String(self.pid)} ${self.started}`, tag],
  );
  const as = (user: string, ...args: string[]) => [
    ...["exec", "--user", user, "--workdir", user === "root" ? "/root" : `/home/${user}`],
    ...["--env", `HOME=${user === "root" ? "/root" : `/home/${user}`}`, id, ...args],
  ];
  /** At first there is nobody to ask, and then it tells when everything has started. */
  const started = async () => {
    for (const end = performance.now() + 60_000; ; await delay(200)) {
      const { output } = await say(
        "docker",
        as("root", "systemctl", "is-system-running", "--wait"),
      );
      if (/^(running|degraded)$/m.test(output)) return;
      if (performance.now() > end) throw new Error(`${name} did not start: ${output}`);
    }
  };
  const machine: Machine = {
    name,
    system,
    host: reachable().host,
    work: "/var/tmp/work",
    // Setting up a server downloads it and waits for a certificate.
    run: (script, user = "person") => say("docker", as(user, "sh", "-c", script), process.env, 3),
    root: (script) => say("docker", as("root", "sh", "-c", script), process.env, 3),
    put: (file, place) => void docker("cp", "--quiet", file, `${id}:${place}`),
    terminal: (script, answers = [], user = "person") => {
      const [first = "", ...rest] = as(user, "sh", "-c", script);
      // Without the advertisement that Docker adds in a terminal.
      const env = { ...process.env, DOCKER_CLI_HINTS: "false" };
      return talk(["docker", first, "--interactive", "--tty", ...rest], answers, env);
    },
    restart: async () => {
      docker("restart", id);
      await started();
    },
    cutPower: async () => {
      docker("restart", "--time", "0", id);
      await started();
    },
    close: () => void docker("rm", "--force", "--volumes", id),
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

/**
 * Not another computer, but another home, and nothing in the environment that leads to the real one.
 * A server here belongs to whoever runs this, and never to the machine unless that is `whole`.
 * The check for that is no protection: it keeps people from starting it on their own Mac by mistake.
 */
function folder(whole = false): Machine {
  if (whole && !(mac && process.env["RUNNER_ENVIRONMENT"] === "github-hosted"))
    throw new Error(`${wholeMac} changes the whole machine, so it runs only on a Mac of GitHub.`);
  const name = ownName();
  const top = mkdtempSync("/tmp/snowblocks-");
  // A run that is killed leaves it, and the next run of any suite removes it.
  claim(top);
  // Short for the same reason as the name.
  const home = path.join(top, "me");
  const work = path.join(top, "work");
  mkdirSync(home);
  mkdirSync(work);
  const env = {
    HOME: home,
    LANG: "en_US.UTF-8",
    // Checks put into the first one what stands in for something of this Mac.
    PATH: `${work}/bin:/usr/bin:/bin:/usr/sbin:/sbin`,
    SHELL: "/bin/zsh",
    ...(!whole && { SNOWBLOCKS_OWN_SERVER: name }),
    TERM: "xterm",
    TMPDIR: work,
    USER: "person",
  } as unknown as NodeJS.ProcessEnv;
  const at = (script: string) => ["-c", `cd "$HOME" && ${script}`];
  return {
    name: whole ? wholeMac : "mac",
    system: ownSystem(),
    host: "127.0.0.1",
    work,
    run: (script) => say("/bin/sh", at(script), env, 3),
    terminal: (script, answers = []) => talk(["/bin/sh", ...at(script)], answers, env),
    root: (script) =>
      whole
        ? say("sudo", ["-n", "/bin/sh", "-c", script], env)
        : Promise.reject(new Error("No test changes this Mac.")),
    put: () => {
      throw new Error("No test changes this Mac.");
    },
    restart: () => {
      endServices(name);
      return logIn(path.join(home, "Library/LaunchAgents"));
    },
    cutPower: () => Promise.reject(new Error("No test changes this Mac.")),
    close: () => {
      endServices(name);
      rmSync(top, { recursive: true, force: true });
    },
  };
}

let clean = false;
export async function open(name: string, system = ownLinux()): Promise<Machine> {
  if (name === wholeMac) return folder(true);
  if (name === "mac") {
    endLeftOvers();
    return folder();
  }
  if (!clean) removeLeftOvers();
  clean = true;
  return container(name, system);
}
/** What containers run here without imitating another processor. */
export const ownLinux = (): SystemName => (mac ? "linux-arm64" : ownSystem());
