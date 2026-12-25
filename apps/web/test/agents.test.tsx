import { createSnowblocksClient } from "@snowblocks/api-client";
import { QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import type { Addresses } from "@/features/address/queries";
import { AgentSettings } from "@/features/agents/agent-settings";
import type { Agent } from "@/features/agents/queries";
import { ago } from "@/lib/dates";
import { newCache } from "@/lib/query-cache";
import { wide } from "./viewport";

const actor = {
  instance_id: "156c4f4a-53d7-4601-8702-c82cee7818ba",
  account_id: "fbcc382d-6a48-437e-83c0-f320faf88b44",
};
let addresses: Addresses;
let agents: Agent[];
/** What the instance says when one is disconnected. Nobody hears it if there is none. */
let disconnected: ((id: string) => Response) | undefined;
const json = { headers: { "content-type": "application/json" } };

const client = createSnowblocksClient("http://127.0.0.1:4123", {
  fetch: async (request) => {
    const { pathname } = new URL(request.url);
    if (pathname === "/api/address") return new Response(JSON.stringify(addresses), json);
    if (pathname === "/api/agents") return new Response(JSON.stringify(agents), json);
    const { agent_id } = (await request.json()) as { agent_id: string };
    if (pathname !== "/api/agents/disconnect" || !disconnected) throw new TypeError("Nobody");
    return disconnected(agent_id);
  },
});
const agent = (id: string, name: string, more: Partial<Agent> = {}): Agent => ({
  ...{ id, name, goes_to: null, current: false },
  created_at: "2026-12-03T09:00:00.000Z",
  used_at: new Date(Date.now() - 12 * 60_000).toISOString(),
  ...more,
});

let copied: string | undefined;
function show() {
  render(
    <QueryClientProvider client={newCache()}>
      <AgentSettings {...{ client, actor }} signedOut={() => {}} />
    </QueryClientProvider>,
  );
  const user = userEvent.setup();
  vi.spyOn(navigator.clipboard, "writeText").mockImplementation((text) => {
    copied = text;
    return Promise.resolve();
  });
  return user;
}

beforeEach(() => {
  addresses = { address: "https://crm.example.com", domain: null, reach: "internet" };
  agents = [];
  disconnected = undefined;
  copied = undefined;
  wide(1024);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("copies the command that each agent understands, at the address of the server", async () => {
  const user = show();
  await screen.findByText("No agent is connected.");
  await screen.findByText(/https:\/\/crm\.example\.com\/mcp/);
  await user.click(screen.getByRole("button", { name: "Copy command" }));
  expect(copied).toBe(
    "claude mcp add --scope user --transport http snowblocks https://crm.example.com/mcp\n" +
      "claude mcp login snowblocks",
  );
  await user.click(screen.getByRole("radio", { name: "Codex" }));
  await user.click(screen.getByRole("button", { name: "Copy command" }));
  expect(copied).toBe("codex mcp add snowblocks --url https://crm.example.com/mcp");
  await user.click(screen.getByRole("radio", { name: "Other" }));
  await user.click(screen.getByRole("button", { name: "Copy address" }));
  expect(copied).toBe("https://crm.example.com/mcp");
});

it("uses the address of this page where the instance has no other", async () => {
  addresses = { address: null, domain: null, reach: "machine" };
  const user = show();
  await user.click(await screen.findByRole("radio", { name: "Other" }));
  await screen.findByText(/can’t reach this machine/);
  await user.click(screen.getByRole("button", { name: "Copy address" }));
  expect(copied).toBe(window.location.origin + "/mcp");
});

it("says who cannot reach it, and only where that is so", async () => {
  const cloud = "Agents that run in the cloud, such as chats on claude.ai,";
  for (const [place, says] of [
    [{ address: null, domain: null, reach: "machine" }, `${cloud} can’t reach this machine.`],
    [
      { address: "https://aspen.tail1a2b.ts.net", domain: null, reach: "network" },
      `${cloud} can’t reach your network.`,
    ],
    [
      { address: "https://203.0.113.24", domain: null, reach: "internet" },
      `${cloud} need your own domain.`,
    ],
    [
      { address: "https://203.0.113.24", domain: "crm.example.com", reach: "internet" },
      "or as a connector in Claude or ChatGPT.",
    ],
  ] satisfies [Addresses, string][]) {
    addresses = place;
    const user = show();
    expect(screen.queryByText(/cloud/)).toBeNull();
    await user.click(await screen.findByRole("radio", { name: "Other" }));
    const text = await screen.findByText(/^Add it as an MCP server in your agent[.,] ./);
    await waitFor(() => expect(text.textContent.endsWith(says)).toBe(true));
    cleanup();
  }
});

it("disconnects the one that someone chose, and says so only once that is certain", async () => {
  agents = [
    agent("a1", "Claude Code"),
    agent("b2", "Chat", { goes_to: "claude.ai" }),
    agent("c3", "Claude Code", { created_at: "2026-11-05T09:00:00.000Z" }),
  ];
  const user = show();
  const [first, chat, third] = await screen.findAllByRole("listitem");
  expect(first!.textContent).toMatch(/Connected .*2026.*, last used 12 minutes ago/);
  expect(chat!.textContent).toMatch(/claude\.ai, connected .*2026/);
  // Two with one name are told apart, also by someone who only hears the button.
  const names = [first, third].map((row) =>
    row!.querySelector("button")!.getAttribute("aria-label"),
  );
  expect(new Set(names).size).toBe(2);

  await user.click(third!.querySelector("button")!);
  const question = await screen.findByRole("alertdialog", { name: /^Disconnect Claude Code ?\?$/ });
  const yes = () => user.click(screen.getByRole("button", { name: "Disconnect" }));
  await yes();
  await screen.findByText("Could not confirm that it’s disconnected. Try again.");
  let ended: string | undefined;
  disconnected = (id) => {
    ended = id;
    agents = agents.filter((one) => one.id !== id);
    return new Response(null, { status: 204 });
  };
  await yes();
  await waitFor(() => expect(question.isConnected).toBe(false));
  expect(ended).toBe("c3");
  await screen.findByText("Claude Code is disconnected.");
  expect(screen.getAllByRole("listitem")).toHaveLength(2);
  await waitFor(() =>
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Connected agents" })),
  );
});

it("says how long ago something was as people do", () => {
  const now = new Date(2026, 11, 18, 9, 30).getTime();
  const at = (...when: [number, number, number, number]) =>
    ago(new Date(2026, ...when).toISOString(), now);
  expect(at(11, 18, 9, 29)).toBe("just now");
  // The clock of the instance can be ahead.
  expect(at(11, 18, 9, 40)).toBe("just now");
  expect(at(11, 18, 9, 18)).toBe("12 minutes ago");
  expect(at(11, 18, 1, 15)).toBe("8 hours ago");
  expect(at(11, 17, 23, 0)).toBe("yesterday");
  expect(at(11, 15, 12, 0)).toBe("3 days ago");
  expect(at(11, 3, 12, 0)).toContain("2026");
});
