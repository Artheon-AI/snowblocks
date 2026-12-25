// A program that connects the way Claude Code and others do, with the client that their makers
// publish for it. Nothing here knows how our side works, except how someone allows it.
import assert from "node:assert/strict";

import {
  Client,
  StreamableHTTPClientTransport,
  UnauthorizedError,
  type OAuthClientProvider,
  type StoredOAuthClientInformation,
  type StoredOAuthTokens,
  type VersionNegotiationMode,
} from "@modelcontextprotocol/client";

import { post, stand } from "./support.mts";
import { expect, type signIn } from "./team.mts";

/** A program that keeps what it needs in memory, and waits on this machine for the answer. */
export async function program(url: string, name: string, mode: VersionNegotiationMode) {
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

/** One that someone allows in a browser that is not looked at. */
export async function connected(
  url: string,
  { cookie, actor }: Pick<Awaited<ReturnType<typeof signIn>>, "cookie" | "actor">,
  name: string,
) {
  const agent = await program(url, name, "auto");
  const asked = await agent.asks();
  const page = await fetch(asked.link, { redirect: "manual" });
  const answer = { actor, request: page.headers.get("location")!.split("/").pop(), allow: true };
  const answered = await expect(await post(url, "agent-access/answer", answer, cookie), 200);
  await fetch((JSON.parse(answered) as { go_to: string }).go_to);
  await asked.finish();
  return agent;
}
