import type { Connection } from "@/lib/desktop";
import type { Transfers, TransfersFrom } from "./types";

/**
 * In a browser with the requests of the page, and in the desktop app through its native side. The
 * code for it only loads once somebody has a file to send or to fetch.
 */
export function transfersOf(from: TransfersFrom, connection: Connection | undefined): Transfers {
  const load = async (): Promise<Transfers> =>
    connection
      ? (await import("./desktop")).throughDesktop(connection, from)
      : (await import("./browser")).throughBrowser(from);
  const lost = { problem: "lost" } as const;
  return {
    send: (content, how) =>
      load().then(
        (all) => all.send(content, how),
        () => lost,
      ),
    fetch: (file, signal) =>
      load().then(
        (all) => all.fetch(file, signal),
        () => lost,
      ),
    save: (file, known) =>
      load().then(
        (all) => all.save(file, known),
        () => lost,
      ),
    ...(connection && {
      show: (savedAs) =>
        load().then(
          (all) => all.show!(savedAs),
          () => false,
        ),
    }),
  };
}
