// Sets the domain of an instance from a terminal, and works at both of its addresses. Names lead
// where the test says, and every connection goes through HTTPS, as it would to a server.
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import path from "node:path";

import { released, shell, type Problem } from "./shell.mts";
import {
  currentActor,
  post,
  sessionCookie,
  stand,
  startNames,
  workspacePassword,
} from "./support.mts";
import { expect, seedTeam } from "./team.mts";
import { startHttpsProxy } from "../../../scripts/https-proxy.ts";
import type { Postgres } from "../../../scripts/postgres.ts";

type Answer = {
  where: { instance: { address: string; because: string } };
  instead_of?: string;
  needs_on?: boolean;
};

export async function checkAddressCommands(database: Postgres) {
  const [ip, domain] = ["https://203.0.113.24", "https://crm.example.com"];
  const copy = "https://copy.example.com";
  const { running, instance_id } = await seedTeam(database, "address-code", undefined, {
    SNOWBLOCKS_PUBLIC_ORIGIN: ip,
  });
  const { url } = running;
  /** Passes everything on and says it is the same instance, which its links then have to say too. */
  const relay = await stand(async (request, response) => {
    const { authorization } = request.headers;
    const body = Buffer.concat(await request.toArray());
    const real = await fetch(url + request.url!, {
      method: request.method!,
      headers: { "content-type": "application/json", ...(authorization && { authorization }) },
      ...(request.method !== "GET" && { body }),
    });
    const text = (await real.text()).replace(/"https?:[^"]*\/connect\//, `"${copy}/connect/`);
    response.writeHead(real.status, { "content-type": "application/json" }).end(text);
  });
  /** Another server, which even knows how to answer. */
  const other = await stand((_, response) => {
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify({ proof: "0123456789abcdef0123456789abcdef" }));
  });
  /** And one that answers everything with something of its own. */
  const parked = await stand((_, response) => {
    response.writeHead(200, { "content-type": "application/json" }).end("{}");
  });
  const proxy = await startHttpsProxy({
    "203.0.113.24": url,
    "crm.example.com": url,
    "hub.example.com": url,
    "copy.example.com": relay.url,
    "other.example.com": other.url,
    "parked.example.com": parked.url,
  });
  const names = await startNames(() => proxy.port);
  const { run, inTerminal, elsewhere } = shell(database, "");
  const trusted = path.join(elsewhere, "proxy.pem");
  writeFileSync(trusted, proxy.certificate);
  const around = (who: string) => ({
    ...{ SNOWBLOCKS_ON: undefined, SNOWBLOCKS_CONFIG_DIR: path.join(elsewhere, who) },
    ...{ HTTPS_PROXY: names.server, NO_PROXY: "", no_proxy: "", SSL_CERT_FILE: trusted },
  });
  const type = (args: string[], who = "alex") =>
    run(args, { url: "", program: released, env: around(who) });
  async function done<T = Answer>(args: string[], who?: string) {
    const { code, output, notes } = await type(args, who);
    assert.deepEqual([code, notes], [0, ""], output);
    return JSON.parse(output) as T;
  }
  async function fails(error: string, args: string[], who?: string) {
    const { code, output } = await type(args, who);
    const problem = JSON.parse(output) as Problem;
    assert.deepEqual([code === 0, problem.error], [false, error], output);
    return problem;
  }
  /** Signs in with a link that this person allows. */
  async function login(address: string, username = "alex") {
    const cookie = sessionCookie(
      await post(url, "sign-in", { instance_id, username, password: workspacePassword }),
    );
    const { link, next_command } = await done<{ link: string; next_command: string }>(
      ["login", address],
      username,
    );
    assert(link.startsWith(address + "/connect/"), link);
    const answer = { actor: await currentActor(url, cookie), request: link.slice(-32) };
    const allowed = post(url, "terminal-sign-in/answer", { ...answer, allow: true }, cookie);
    await expect(await allowed, 204);
    return done(next_command.split(" ").slice(1), username);
  }
  const show = (...on: string[]) =>
    done<{ address: string | null; domain: string | null }>(["address", "show", ...on]);

  // It opens at its IP address, without any domain.
  await login(ip);
  assert.partialDeepStrictEqual(await show(), { address: ip, domain: null });
  await done(["workspace", "use", "North"]);

  // Only a domain that leads to this very instance counts, and only an administrator sets it.
  await fails("invalid_domain", ["address", "use", "203.0.113.24"]);
  await fails("domain_unproven", ["address", "use", "other.example.com"]);
  await login(ip, "bea");
  await fails("forbidden", ["address", "use", "crm.example.com"], "bea");
  const early = await fails("domain_not_ready", ["address", "use", "parked.example.com"]);
  assert.match(early.message, /Something other than Snowblocks answered/);
  assert.match(early.next, /A record for parked\.example\.com with the value 203\.0\.113\.24/);
  assert.partialDeepStrictEqual(await show(), { address: ip, domain: null });
  await done(["address", "use", "https://CRM.example.com/"]);
  assert.partialDeepStrictEqual(await show(), { address: ip, domain: "crm.example.com" });
  await fails("forbidden", ["address", "remove"], "bea");
  // A terminal still signs in where it asked to.
  await login(ip, "bea");

  // The instance that commands use says that the domain is its own. So they go on there, in the
  // workspace that was chosen, and nobody has to say which of the two addresses they mean.
  const signedIn = await login(domain);
  assert.equal(signedIn.instead_of, ip);
  assert(!("needs_on" in signedIn));
  const added = await done(["block", "add", "Wiki", "wiki.example"]);
  assert.deepEqual(added.where.instance, { address: domain, because: "default" });
  const { blocks } = await done<{ blocks: { name: string }[] }>(["block", "list", "--on", ip]);
  assert.deepEqual(
    blocks.map(({ name }) => name),
    ["Wiki"],
  );

  // Someone else who claims to be the same instance changes nothing.
  assert(!("instead_of" in (await login(copy))));
  assert.equal((await show()).address, ip);
  assert.equal((await done(["block", "list"])).where.instance.address, domain);
  await done(["logout", copy]);

  const typed = { url: "", program: released, env: around("alex") };
  /** What a person reads as the next command. */
  async function next(args: string[]) {
    const { text } = await inTerminal(args, typed);
    return /Next: (.+)/.exec(text)?.[1] ?? assert.fail(text);
  }
  /** Commands that name no instance work there, in the workspace from before. */
  async function goesOnAt(address: string) {
    const { where } = await done<{ where: { instance: unknown; workspace: { name: string } } }>([
      ...["block", "list"],
    ]);
    assert.deepEqual(where.instance, { address, because: "default" });
    assert.equal(where.workspace.name, "North");
  }
  const shown = await inTerminal(["address", "show"], typed);
  assert.match(shown.text, /Domain +https:\/\/crm\.example\.com\n +Server +https:\/\/203\.0/);

  // Whoever changes the domain while they work there signs in at the new one and goes on.
  const hub = "https://hub.example.com";
  assert.equal(await next(["address", "use", "hub.example.com"]), `snowblocks login ${hub}`);
  await login(hub);
  await goesOnAt(hub);
  // Whoever removes it goes on at the address of the server, where they are still signed in.
  const look = await next(["address", "remove"]);
  assert.equal(look, `snowblocks address show --on ${ip}`);
  assert.partialDeepStrictEqual(await show(), { address: ip, domain: null });
  await goesOnAt(ip);
  assert.equal(await next(["address", "remove"]), "snowblocks address show");

  // Or they sign in there first.
  await done(["address", "use", "crm.example.com"]);
  await login(domain);
  await done(["logout", ip]);
  assert.equal(await next(["address", "remove"]), `snowblocks login ${ip}`);
  await login(ip);
  await goesOnAt(ip);

  names.close();
  await Promise.all([proxy.close(), relay.close(), other.close(), parked.close(), running.stop()]);
}
