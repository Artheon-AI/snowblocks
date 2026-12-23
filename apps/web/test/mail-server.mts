import { once } from "node:events";
import { createServer, type Socket } from "node:net";
import { setTimeout as delay } from "node:timers/promises";
import { TLSSocket, createServer as createTlsServer } from "node:tls";

import { certificate } from "../../../scripts/https-proxy.ts";

/** The points of an SMTP conversation at which a mail server can answer something else. */
type Step = "connect" | "ehlo" | "starttls" | "auth" | "mail" | "rcpt" | "data" | "content";
/**
 * A reply such as `450 4.2.0 Later`, or what a server does instead of replying. The one
 * that `vanish`es took the message, and the sender never hears of it.
 */
type Answer = `${number} ${string}` | "drop" | "vanish" | "stall";
type Taken = { from: string; to: string[]; data: string };

export const mailAccount = { username: "post", password: "synthetic mail passphrase" };

/**
 * A mail server for these checks. It passes nothing on, and keeps what it took. `given` also
 * has the messages that it was handed and refused.
 */
export async function startMailServer({ tls = "none" as "none" | "starttls" | "tls" } = {}) {
  const { key, cert } = certificate(["localhost"]);
  const taken: Taken[] = [];
  const given: Taken[] = [];
  const steps: string[] = [];
  const sockets = new Set<Socket>();
  const planned = new Map<Step, Answer[]>();
  const held = new Map<Step, { reached: () => void; released: Promise<void> }>();
  let connections = 0;

  function serve(raw: Socket) {
    connections++;
    sockets.add(raw);
    raw.on("error", () => {}).on("close", () => sockets.delete(raw));
    let socket: Socket = raw;
    let secure = tls === "tls";
    let buffer = "";
    let mail: Taken = { from: "", to: [], data: "" };
    let expects: "command" | "login" | "password" | "content" = "command";
    let user = "";
    let busy = Promise.resolve();
    const say = (reply: string) => {
      if (socket.writable) socket.write(reply + "\r\n");
    };

    /** Answer like an ordinary server, unless a check planned something else. */
    async function answer(step: Step, usual: string, then?: () => void) {
      steps.push(step);
      const hold = held.get(step);
      if (hold) {
        held.delete(step);
        hold.reached();
        await hold.released;
      }
      const plan = planned.get(step)?.shift() ?? usual;
      if (plan === "stall") return;
      if (plan === "drop" || plan === "vanish") {
        if (plan === "vanish") then?.();
        socket.destroy();
        return;
      }
      if (plan === usual) then?.();
      say(plan);
    }
    function signIn(name: string, password: string) {
      const right = name === mailAccount.username && password === mailAccount.password;
      return answer("auth", right ? "235 2.7.0 Welcome" : "535 5.7.8 Wrong username or password");
    }
    const plain = (encoded: string) => Buffer.from(encoded, "base64").toString();
    async function line(text: string) {
      if (expects === "login" || expects === "password") {
        if (expects === "login") {
          user = plain(text);
          expects = "password";
          return say("334 UGFzc3dvcmQ6");
        }
        expects = "command";
        return signIn(user, plain(text));
      }
      const [verb = "", ...rest] = text.split(" ");
      const address = /<(.*)>/.exec(text)?.[1] ?? "";
      switch (verb.toUpperCase()) {
        case "EHLO": {
          const offers = ["mail.test", "8BITMIME", "ENHANCEDSTATUSCODES"];
          if (tls === "starttls" && !secure) offers.push("STARTTLS");
          else offers.push("AUTH PLAIN LOGIN");
          const all = offers.map((o, i) => `250${i < offers.length - 1 ? "-" : " "}${o}`);
          return answer("ehlo", all.join("\r\n"));
        }
        case "STARTTLS":
          return answer("starttls", "220 2.0.0 Go ahead", () => {
            queueMicrotask(() => {
              secure = true;
              socket.removeAllListeners("data");
              socket = new TLSSocket(raw, { isServer: true, key, cert });
              listen();
            });
          });
        case "AUTH": {
          const [, name = "", password = ""] = plain(rest[1] ?? "").split("\0");
          if (rest[0]?.toUpperCase() === "PLAIN") return signIn(name, password);
          expects = "login";
          return say("334 VXNlcm5hbWU6");
        }
        case "MAIL":
          mail = { from: address, to: [], data: "" };
          return answer("mail", "250 2.1.0 OK");
        case "RCPT":
          return answer("rcpt", "250 2.1.5 OK", () => mail.to.push(address));
        case "DATA":
          return answer("data", "354 Go on", () => (expects = "content"));
        case "QUIT":
          say("221 2.0.0 Bye");
          return void socket.end();
        default:
          return say("250 2.0.0 OK");
      }
    }
    function listen() {
      socket.on("error", () => {});
      socket.on("data", (chunk: Buffer) => {
        buffer += chunk.toString("latin1");
        busy = busy.then(async () => {
          for (;;) {
            const end = expects === "content" ? "\r\n.\r\n" : "\r\n";
            const at = buffer.indexOf(end);
            if (at < 0) return;
            const text = buffer.slice(0, at);
            buffer = buffer.slice(at + end.length);
            if (expects !== "content") await line(text);
            else {
              expects = "command";
              const whole = { ...mail, data: text.replace(/^\./gm, "") };
              given.push(whole);
              await answer("content", "250 2.0.0 Queued", () => taken.push(whole));
            }
          }
        });
      });
    }
    listen();
    void answer("connect", "220 mail.test ESMTP");
  }

  const server =
    tls === "tls" ? createTlsServer({ key, cert }, serve) : createServer((s) => serve(s));
  server.on("tlsClientError", () => {});
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("No port");
  const until = async (done: () => boolean, what: string, seconds = 10) => {
    for (let i = 0; !done(); i++) {
      if (i > seconds * 50) throw new Error(`Waited in vain for ${what}`);
      await delay(20);
    }
  };
  return {
    ...{ port: address.port, taken, given, steps, cert, until },
    connections: () => connections,
    /** What the next conversations get to hear at this step, one answer for each. */
    plan(step: Step, ...answers: Answer[]) {
      planned.set(step, answers);
    },
    /** Wait at this step, once, until told to go on. */
    hold(step: Step) {
      let reached = () => {};
      let release = () => {};
      const arrived = new Promise<void>((resolve) => (reached = resolve));
      held.set(step, { reached, released: new Promise((resolve) => (release = resolve)) });
      return { arrived, release };
    },
    /** The next message, after those that were there. */
    async next(after = taken.length) {
      await until(() => taken.length > after, "a message");
      return taken[after]!;
    },
    async close() {
      for (const socket of sockets) socket.destroy();
      server.close();
      await once(server, "close");
    },
  };
}
export type MailServer = Awaited<ReturnType<typeof startMailServer>>;

/** The parts of a message as its reader gets them. */
export function readMessage(data: string) {
  const [head = "", ...body] = data.split("\r\n\r\n");
  const unfold = (text: string) =>
    Object.fromEntries(
      text
        .replace(/\r\n[ \t]+/g, " ")
        .split("\r\n")
        .map((line) => {
          const at = line.indexOf(":");
          return [line.slice(0, at).toLowerCase(), line.slice(at + 1).trim()];
        }),
    ) as Record<string, string>;
  const words = (text = "") =>
    text
      .replace(/\?=\s+=\?/g, "?==?")
      .replace(/=\?utf-8\?b\?([^?]*)\?=/gi, (_, part: string) =>
        Buffer.from(part, "base64").toString("latin1"),
      );
  const headers = unfold(head);
  const boundary = /boundary="([^"]+)"/.exec(headers["content-type"] ?? "")?.[1];
  const parts = body
    .join("\r\n\r\n")
    .split(`--${String(boundary)}`)
    .slice(1, -1)
    .map((part) => {
      const [partHead = "", ...rest] = part.replace(/^\r\n/, "").split("\r\n\r\n");
      const { "content-type": type = "", "content-transfer-encoding": encoding = "" } =
        unfold(partHead);
      const raw = rest.join("\r\n\r\n");
      const bytes =
        encoding === "base64"
          ? Buffer.from(raw, "base64")
          : Buffer.from(
              encoding === "quoted-printable"
                ? raw
                    .replace(/=\r\n/g, "")
                    .replace(/=([0-9A-F]{2})/g, (_, hex: string) =>
                      String.fromCharCode(parseInt(hex, 16)),
                    )
                : raw,
              "latin1",
            );
      return { type, text: bytes.toString("utf8") };
    });
  const part = (type: string) => parts.find((p) => p.type.startsWith(type))?.text ?? "";
  const [text, html] = [part("text/plain"), part("text/html")];
  return {
    ...{ head, headers, text, html },
    subject: Buffer.from(words(headers["subject"]), "latin1").toString("utf8"),
    link: /https?:\/\/\S+\/(?:join|reset)#\S+/.exec(text)?.[0] ?? "",
    code: /^Your code: (\d{8})\r?$/m.exec(text)?.[1] ?? "",
  };
}
