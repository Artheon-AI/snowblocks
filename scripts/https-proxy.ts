import { execFileSync } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { request } from "node:http";
import { createServer } from "node:https";
import { isIP } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { pipeline } from "node:stream";

/** A one-day certificate that only this process holds. Nothing trusts it. */
export function certificate(names: string[]) {
  const dir = mkdtempSync(path.join(tmpdir(), "snowblocks-tls-"));
  try {
    const [key, cert] = [path.join(dir, "key.pem"), path.join(dir, "cert.pem")];
    execFileSync(
      "openssl",
      [
        ...["req", "-x509", "-nodes", "-days", "1", "-subj", "/CN=Snowblocks rehearsal"],
        ...["-newkey", "rsa:2048", "-keyout", key, "-out", cert],
        ...[
          "-addext",
          "subjectAltName=" + names.map((name) => (isIP(name) ? "IP:" : "DNS:") + name).join(","),
        ],
        // macOS accepts no certificate for a server without it, even one it is told to trust.
        ...["-addext", "extendedKeyUsage=serverAuth"],
      ],
      { stdio: "pipe" },
    );
    return { key: readFileSync(key), cert: readFileSync(cert) };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * A disposable stand-in for the HTTPS proxy an operator runs. It listens on
 * loopback, picks an upstream by host name and forwards the Host header as it
 * arrived. Responses pass through as they are produced, however long they last,
 * unless it `buffers`: then it holds each one back until it is complete.
 */
export async function startHttpsProxy(
  routes: Record<string, string>,
  { port = 0, buffers = false } = {},
) {
  const identity = certificate(Object.keys(routes));
  const server = createServer(identity, (incoming, outgoing) => {
    const target = routes[incoming.headers.host?.replace(/:\d+$/, "") ?? ""];
    if (!target) {
      outgoing.writeHead(404, { "content-type": "text/plain" }).end("Unknown host name.\n");
      return;
    }
    const { hostname, port } = new URL(target);
    const upstream = request(
      {
        ...{ hostname, port, method: incoming.method, path: incoming.url },
        headers: incoming.headers,
        agent: false,
      },
      (response) => {
        const { connection: _, "keep-alive": __, ...headers } = response.headers;
        if (buffers) {
          const parts: Buffer[] = [];
          response.on("data", (part: Buffer) => parts.push(part));
          response.on("error", () => outgoing.destroy());
          response.on("end", () =>
            outgoing.writeHead(response.statusCode ?? 502, headers).end(Buffer.concat(parts)),
          );
          return;
        }
        outgoing.writeHead(response.statusCode ?? 502, headers);
        // A stream may stay silent for a while. Announce it straight away.
        outgoing.flushHeaders();
        // Ends both sides together, so each notices when the other goes away.
        pipeline(response, outgoing, () => {});
      },
    );
    upstream.on("error", () => {
      if (outgoing.headersSent) outgoing.destroy();
      else
        outgoing
          .writeHead(502, { "content-type": "text/plain", "cache-control": "no-store" })
          .end("Nothing answers behind this address. Check that Snowblocks is running.\n");
    });
    outgoing.on("close", () => upstream.destroy());
    incoming.pipe(upstream);
  });
  server.listen(port, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("The HTTPS proxy has no port.");
  return {
    port: address.port,
    /** For a program that is told to trust it. */
    certificate: identity.cert,
    async close() {
      const closed = once(server, "close");
      server.close();
      server.closeAllConnections();
      await closed;
    },
  };
}
