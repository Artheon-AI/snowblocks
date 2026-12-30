import { connect, createServer } from "node:net";

// bun scripts/speed/bridge.ts HERE THERE
// Whoever connects here talks to whoever listens there. Both are a port or the path of a socket.
//
// Docker without root takes every connection through a program of its own, which held back half of the
// answers for 200 ms. So `just speed` goes around it there: a socket in a folder that a container shares
// leads from one of these to another, one on each side.

const [here, there] = process.argv
  .slice(2)
  .map((one) => (/^\d+$/.test(one) ? { host: "127.0.0.1", port: Number(one) } : { path: one }));
createServer((from) => {
  const to = connect(there!);
  from.setNoDelay(true);
  to.setNoDelay(true);
  from.pipe(to).pipe(from);
  from.on("error", () => to.destroy()).on("close", () => to.destroy());
  to.on("error", () => from.destroy()).on("close", () => from.destroy());
}).listen(here);
