import { invoke } from "@tauri-apps/api/core";

/** What went wrong with the server on this machine, as the app says it. */
export type Trouble = { error: string; message: string };
export type Condition =
  | "unsupported"
  | "missing"
  | "setting_up"
  | "unfinished"
  | "starting"
  | "updating"
  | "running"
  | "stopped"
  | "failing";
/** Whether it is there in a moment without anybody doing something. */
export const comesBack = ({ condition }: Machine) =>
  condition === "starting" || condition === "updating";
/** The server that this app set up on this machine, for the person who uses it. */
export type Machine = {
  condition: Condition;
  /** Where it answers, once that is decided. */
  address: string | null;
  /** How many of the three steps of setup are done. */
  done: number;
  starts_at_login: boolean;
  trouble: Trouble | null;
};
/** Where it answers, with the link for the first account if nobody has one. */
export type Ready = { address: string; link: string | null };

/** What the app does for it. Each of these fails with a `Trouble`. */
export const machineHost = {
  look: () => invoke<Machine>("look_at_machine"),
  setUp: () => invoke<Ready>("set_up_machine"),
  start: () => invoke<void>("start_machine"),
  stop: () => invoke<void>("stop_machine"),
  startAtLogin: (start: boolean) => invoke<void>("start_machine_at_login", { start }),
  remove: (data: boolean) => invoke<void>("remove_machine", { data }),
  link: () => invoke<string | null>("link_to_machine"),
};

export const noMachine: Machine = {
  condition: "unsupported",
  address: null,
  done: 0,
  starts_at_login: false,
  trouble: null,
};

/**
 * Where the server on this machine is, so that no page shows its number to anybody. The app knows
 * it before it draws anything, and says it again when it changes.
 */
let own: string | null = null;
export function nameOwn(address: string | null) {
  own = address;
}
export const isOwn = (address: string) => address === own;

/** Whatever was thrown, in the shape in which it is shown. */
export function troubleIn(error: unknown): Trouble {
  if (error && typeof error === "object" && "error" in error && "message" in error)
    return error as Trouble;
  return { error: "unknown", message: "The app could not confirm that this was done." };
}

const nexts: Record<string, string> = {
  no_releases: "Check your internet connection, then try again. It goes on where it stopped.",
  no_download: "Make room, then try again.",
  too_little_space: "Make room, then try again.",
  system_too_old: "Update macOS, then try again.",
  newer_version: "Update the app, then try again.",
  other_installation:
    "This app didn’t make it, so it stays as it is. Move it away, then try again.",
  port_in_use: "Quit that program, then try again.",
  release_refused: "Nothing was installed. Try again later.",
  setup_runs: "Try again in a moment.",
};
/** In place of a message that is for whoever types commands. */
const messages: Record<string, string> = {
  updating: "The update takes much longer than it should.",
  no_releases: "Snowblocks could not be downloaded.",
  newer_version: "A newer version of Snowblocks is out, and this app can only set up its own.",
};
/** What happened, and what to do about it. */
export const describeTrouble = ({ error, message }: Trouble) =>
  `${messages[error] ?? message} ${nexts[error] ?? "Try again."}`;
