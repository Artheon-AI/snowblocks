import net from "node:net";

/** Say why nothing can start on this port, or nothing if it is free. */
export async function portProblem(host: string, port: number) {
  // macOS lets a second program take a port from one that listens on all addresses, so ask first.
  const answers = await new Promise<boolean>((resolve) => {
    const probe = net.connect({ host, port });
    probe.once("connect", () => {
      probe.destroy();
      resolve(true);
    });
    probe.once("error", () => resolve(false));
  });
  if (answers) return "already in use";
  return new Promise<string | undefined>((resolve) => {
    const probe = net.createServer();
    probe.once("error", (error: NodeJS.ErrnoException) =>
      resolve(error.code === "EADDRINUSE" ? "already in use" : "unavailable"),
    );
    probe.listen({ host, port, exclusive: true }, () => probe.close(() => resolve(undefined)));
  });
}
