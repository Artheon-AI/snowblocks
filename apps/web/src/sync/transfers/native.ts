import type { components } from "@snowblocks/api-client";
import { Channel, invoke } from "@tauri-apps/api/core";

/** Which file goes where. `transfer` is an ID of the page's own, with which it can stop it. */
type Transfer = {
  connection: string;
  workspace: components["schemas"]["WorkspaceContext"];
  transfer: string;
};

/** What the native side of the desktop app does with files. */
export const native = {
  /**
   * Send the content of a file. It is the body of the call, so what else belongs to it goes in
   * headers. `sent` hears the number of bytes that are sent so far.
   */
  sendFile(
    content: Uint8Array,
    { connection, workspace, transfer }: Transfer,
    sent: (bytes: number) => void,
  ) {
    return invoke<{ upload: string }>("send_file", content, {
      headers: {
        "snowblocks-connection": connection,
        "snowblocks-workspace": JSON.stringify(workspace),
        "snowblocks-transfer": transfer,
        "snowblocks-progress": new Channel<number>(sent).toJSON(),
      },
    });
  },
  /** The content of a file, by the ID of its record, for the page to draw. */
  fetchFile: (file: Transfer & { file: string }) =>
    invoke<ArrayBuffer>("fetch_file", { ...file, name: null }),
  /** Save it in Downloads instead. A name that is taken gets a number, and the answer has it. */
  saveFile: (file: Transfer & { file: string }, name: string) =>
    invoke<{ name: string }>("fetch_file", { ...file, name }),
  /** Show one that this run of the app saved in Downloads. */
  showFile: (name: string) => invoke<void>("show_file", { name }),
  /** Stop sending or fetching one. That call then fails with `stopped`. */
  stopFile: (transfer: string) => invoke<void>("stop_file", { transfer }),
};
