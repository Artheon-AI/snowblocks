// An agent connects the way Claude Code and others do, with the client that their makers publish
// for it. Nothing here knows how our side works.
import assert from "node:assert/strict";
import path from "node:path";

import {
  Client,
  StreamableHTTPClientTransport,
  UnauthorizedError,
  type OAuthClientProvider,
  type StoredOAuthClientInformation,
  type StoredOAuthTokens,
  type VersionNegotiationMode,
} from "@modelcontextprotocol/client";
import type { Browser, Page } from "playwright";

import { stand, workspacePassword } from "./support.mts";
import type { Postgres } from "../../../scripts/postgres.ts";
import { fits, seedTeam, signIn } from "./team.mts";

/** A program that keeps what it needs in memory, and waits on this machine for the answer. */
async function program(url: string, name: string, mode: VersionNegotiationMode) {
  let answered: (query: URLSearchParams) => void = () => {};
  const listener = await stand((request, response) => {
    answered(new URL(request.url!, listener.url).searchParams);
    response.setHeader("content-type", "text/html");
    response.end("<h1>Back at the agent</h1>");
  });
  const redirect = listener.url + "/callback";
  let known: StoredOAuthClientInformation | undefined;
  let tokens: StoredOAuthTokens | undefined;
  let verifier = "";
  let opened: URL | undefined;
  const state = crypto.randomUUID();
  const provider: OAuthClientProvider = {
    redirectUrl: redirect,
    clientMetadata: { client_name: name, redirect_uris: [redirect] },
    state: () => state,
    clientInformation: () => known,
    saveClientInformation: (information) => void (known = information),
    tokens: () => tokens,
    saveTokens: (issued) => void (tokens = issued),
    redirectToAuthorization: (address) => void (opened = address),
    saveCodeVerifier: (drawn) => void (verifier = drawn),
    codeVerifier: () => verifier,
  };
  const transport = () =>
    new StreamableHTTPClientTransport(new URL("/mcp", url), { authProvider: provider });
  const client = () => new Client({ name, version: "1.0.0" }, { versionNegotiation: { mode } });
  return {
    /** Ask for access. Gives the address that it opens in a browser, and what comes back. */
    async asks() {
      opened = undefined;
      const back = new Promise<URLSearchParams>((resolve) => (answered = resolve));
      const first = transport();
      await assert.rejects(client().connect(first), UnauthorizedError);
      assert(opened, "It opened nothing");
      return {
        link: String(opened),
        back,
        finish: async () => {
          const query = await back;
          assert.equal(query.get("state"), state);
          await first.finishAuth(query);
        },
      };
    },
    async connect() {
      const connected = client();
      await connected.connect(transport());
      return connected;
    },
    tokens: () => tokens,
    close: () => listener.close(),
  };
}

export async function browserAgents(database: Postgres, browser: Browser) {
  // The server also serves the app, as it does for people.
  const { running, instance_id } = await seedTeam(database, "agents", undefined, {
    SNOWBLOCKS_WEB_DIR: path.resolve("apps/web/dist"),
  });
  const { url } = running;
  const context = await browser.newContext({
    ...{ hasTouch: true, isMobile: true, reducedMotion: "reduce" },
    viewport: { width: 320, height: 640 },
  });
  const page = await context.newPage();
  page.setDefaultTimeout(9000);
  const allow = page.getByRole("button", { name: "Allow", exact: true });
  const says = (at: Page, title: string) =>
    at.getByRole("heading", { name: title, exact: true }).waitFor();
  const enter = async (at: Page, username: string) => {
    await at.getByLabel("Username").fill(username);
    await at.getByLabel("Password", { exact: true }).fill(workspacePassword);
    await at.getByRole("button", { name: "Sign in", exact: true }).tap();
  };

  // Signing in on the way leads back to the same question, and answers nothing.
  const name = "An agent with a rather long name for what it is";
  const mine = await program(url, name, "auto");
  const asked = await mine.asks();
  await page.goto(asked.link);
  const question = page.url();
  assert.match(question, new RegExp(`^${url}/agent/[0-9a-f]{32}$`));
  await enter(page, "alex");
  await says(page, `Connect ${name}?`);
  await page.getByText(`It wants to use ${new URL(url).host} as alex.`).waitFor();
  await page.getByText("The access goes to a program on this machine.").waitFor();
  await fits(page);
  assert.equal(page.url(), question);
  await allow.focus();
  await page.keyboard.press("Enter");
  await says(page, "Back at the agent");
  await asked.finish();
  await page.goto(question);
  await says(page, "This request was already used");

  // It adds a block, and someone else sees that in the app at once.
  const dev = await browser.newContext({
    ...{ hasTouch: true, reducedMotion: "reduce" },
    viewport: { width: 1200, height: 860 },
  });
  const theirs = await dev.newPage();
  theirs.setDefaultTimeout(9000);
  const north = (await (await signIn(url, instance_id, "dev")).enter("North")).context;
  await theirs.goto(`${url}/instances/${instance_id}/workspaces/${north.workspace_id}`);
  await enter(theirs, "dev");
  await says(theirs, "North");
  const block = theirs.getByRole("button", { name: /^Customers of the agent, opens / });
  assert.equal(await block.count(), 0);
  const client = await mine.connect();
  assert.equal(client.getNegotiatedProtocolVersion(), "2026-07-28");
  assert((await client.listTools()).tools.some((tool) => tool.name === "block_add"));
  const added = await client.callTool({
    name: "block_add",
    arguments: { app: "Customers of the agent", address: "crm.example", workspace: "North" },
  });
  assert(!added.isError, JSON.stringify(added));
  await block.waitFor();
  const { link } = added.structuredContent as { link: string };
  await theirs.goto(link);
  await says(theirs, "Customers of the agent");

  // Its hour is over, and it goes on without anyone noticing.
  const before = mine.tokens()!;
  database.sql("UPDATE sessions SET expires_at = now() WHERE kind = 'agent'");
  const list = { name: "block_list", arguments: { workspace: "North" } };
  assert(!(await client.callTool(list)).isError);
  assert.notEqual(mine.tokens()!.access_token, before.access_token);
  assert.notEqual(mine.tokens()!.refresh_token, before.refresh_token);
  await client.close();

  // One that speaks the version before does the same.
  const other = await program(url, "Another agent", "legacy");
  const second = await other.asks();
  await page.goto(second.link);
  await allow.tap();
  await says(page, "Back at the agent");
  await second.finish();
  const older = await other.connect();
  assert.equal(older.getNegotiatedProtocolVersion(), "2025-11-25");
  assert(!(await older.callTool(list)).isError);
  await older.close();

  // An agent that hears no waits for nothing, and gets nothing.
  const unwanted = await program(url, "Unwanted", "auto");
  const third = await unwanted.asks();
  await page.goto(third.link);
  await page.getByRole("button", { name: "Don’t allow" }).tap();
  assert.equal((await third.back).get("error"), "access_denied");
  await says(page, "Back at the agent");
  assert.equal(unwanted.tokens(), undefined);
  await page.goto(question.replace(/[0-9a-f]{32}$/, "invalid"));
  await says(page, "This request isn’t valid");

  // A page framing the question could trick a person into allowing it.
  const framed = await unwanted.asks();
  await page.goto(url);
  const readable = await page.evaluate(async (src) => {
    const frame = document.createElement("iframe");
    const loaded = new Promise((resolve) => frame.addEventListener("load", resolve));
    frame.src = src;
    document.body.append(frame);
    await loaded;
    return !!frame.contentDocument;
  }, framed.link);
  assert(!readable, "Even a page of our own cannot hold it");

  // Someone else is at this browser.
  await page.goto(framed.link);
  await page.getByRole("button", { name: "Use another account" }).tap();
  await page.getByLabel("Username").waitFor();
  assert.equal(unwanted.tokens(), undefined);

  for (const one of [mine, other, unwanted]) await one.close();
  await Promise.all([context.close(), dev.close()]);
  await running.stop();
}
