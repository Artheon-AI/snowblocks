import type { SnowblocksApiClient, components } from "@snowblocks/api-client";

/**
 * Why content did not get to the server or back. Whoever tries again does no harm: content that no
 * record names is no file, and goes by itself.
 */
export type TransferProblem =
  /** Whoever asked for it does not want it any more. */
  | "stopped"
  /** The file on this machine changed, moved or cannot be read. */
  | "unreadable"
  | "too_large"
  /** Somebody dropped a folder. */
  | "folder"
  | "lost"
  /** The server has no folder for files, or cannot use it now. */
  | "no_folder"
  /** The disk of the server is almost full. */
  | "no_room"
  /** The record is there, and its content is not in that folder. */
  | "missing"
  /** There is no such file, or none that this person may see. */
  | "gone"
  | "refused"
  | "server_too_old"
  | "app_too_old"
  /** The folder for downloads would not take it. */
  | "not_saved";
type Problem = { problem: TransferProblem };

/** The one place that sends the content of files and fetches it. No address leads to any of it. */
export type Transfers = {
  /** `sent` hears how many bytes are on their way or there. The ID goes into the save that follows. */
  send: (
    content: Blob,
    how: { signal: AbortSignal; sent: (bytes: number) => void },
  ) => Promise<{ upload: string } | Problem>;
  /** The content of a file, by the ID of its record, for a page that draws it. */
  fetch: (file: string, signal: AbortSignal) => Promise<{ content: Blob } | Problem>;
  /**
   * Save it under its name where downloads go. `known` is the content if the page has it already.
   * The desktop app says what it is called there, which a browser shows by itself.
   */
  save: (
    file: { id: string; name: string },
    known?: Blob,
  ) => Promise<{ savedAs?: string } | Problem>;
  /** Show one that was saved in its folder. Says whether it is still there. */
  show?: (savedAs: string) => Promise<boolean>;
};
export type TransfersFrom = {
  client: SnowblocksApiClient;
  workspace: components["schemas"]["WorkspaceContext"];
  /** The server does not know this session or membership any more. */
  refused: () => void;
};
