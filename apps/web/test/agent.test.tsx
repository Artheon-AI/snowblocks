import { createSnowblocksClient } from "@snowblocks/api-client";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";

import { SnowblocksApp } from "@/app";

const { left } = vi.hoisted(() => ({ left: [] as string[] }));
vi.mock("@/lib/leave-for", () => ({ leaveFor: (address: string) => left.push(address) }));

const actor = {
  instance_id: "156c4f4a-53d7-4601-8702-c82cee7818ba",
  account_id: "fbcc382d-6a48-437e-83c0-f320faf88b44",
};
const request = "00112233445566778899aabbccddeeff";
const callback = "http://127.0.0.1:49321/callback?code=x&state=y";
afterEach(() => {
  cleanup();
  left.length = 0;
});

/** Open the page that an agent sends someone to. `replies` are what the instance says to each
 * answer, in turn. */
function visit(
  replies: (Response | "lost")[] = [],
  {
    goes_to = null as string | null,
    preview = undefined as Response | undefined,
    link = request,
  } = {},
) {
  const answers: unknown[] = [];
  const asked: string[] = [];
  const origin = window.location.origin;
  const client = createSnowblocksClient(origin, {
    fetch: async (input) => {
      const sent = new Request(input);
      const path = new URL(sent.url).pathname;
      asked.push(path);
      if (path === "/api/health") return json({ status: "ok" });
      if (path === "/api/readiness")
        return json({ status: "signed_in", ...actor, username: "alex", name: "Alex Stone" });
      const body: unknown = await sent.json();
      if (path === "/api/agent-access/preview") {
        expect(body).toEqual({ actor, request });
        const expires_at = "2030-01-01T00:00:00.000Z";
        return (
          preview ?? json({ name: "Claude Code", address: "crm.example.com", goes_to, expires_at })
        );
      }
      expect(path).toBe("/api/agent-access/answer");
      answers.push(body);
      const reply = replies.shift()!;
      if (reply === "lost") throw new TypeError("Failed to fetch");
      return reply;
    },
  });
  render(<SnowblocksApp apiBaseUrl={origin} apiClient={client} initialPath={`/agent/${link}`} />);
  return { answers, asked };
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const press = async (name: string) => userEvent.click(await screen.findByRole("button", { name }));

it("says who asks, for what, and where the access goes", async () => {
  const { answers } = visit([json({ go_to: callback })]);
  expect((await screen.findByRole("heading")).textContent).toBe("Connect Claude Code?");
  expect(screen.getByText(/It wants to use/).textContent).toBe(
    "It wants to use crm.example.com as Alex Stone (alex).",
  );
  expect(screen.getByText(/The access goes to/).textContent).toBe(
    "The access goes to a program on this machine.",
  );
  expect(
    screen.getByText(
      /except change your password, sign in anyone else, hand over or delete a workspace, or erase a contact for good\./,
    ),
  ).toBeTruthy();
  expect(answers).toEqual([]);
  await press("Allow");
  expect(await screen.findByText("You allowed it")).toBeTruthy();
  // It gets its access only now, and may not come for it.
  expect(screen.queryByText(/is connected\.?$/)?.textContent).toBe(
    "Go back to your agent. Settings shows whether it is connected.",
  );
  expect(answers).toEqual([{ actor, request, allow: true }]);
  expect(left).toEqual([callback]);
});

it("names the website that gets the access, and stays here after someone refuses it", async () => {
  const { answers } = visit([json({ go_to: null })], { goes_to: "chat.example" });
  expect((await screen.findByText(/The access goes to/)).textContent).toBe(
    "The access goes to chat.example.",
  );
  await press("Don’t allow");
  expect(await screen.findByText("Nothing was connected")).toBeTruthy();
  expect(answers).toEqual([{ actor, request, allow: false }]);
  expect(left).toEqual([]);
});

it("keeps the question when nobody knows whether the answer arrived", async () => {
  const { answers } = visit(["lost", json({ go_to: callback })]);
  await press("Allow");
  expect(await screen.findByText(/Could not confirm your answer/)).toBeTruthy();
  expect(left).toEqual([]);
  await press("Allow");
  expect(await screen.findByText("You allowed it")).toBeTruthy();
  expect(answers).toHaveLength(2);
});

it.each([
  ["sign_in_unknown", 404, "This request isn’t valid"],
  ["sign_in_used", 410, "This request was already used"],
  ["sign_in_refused", 410, "This request was refused"],
  ["sign_in_expired", 410, "This request has expired"],
  ["rate_limited", 429, "Too many attempts"],
] as const)("says why a request asks for nothing: %s", async (error, status, title) => {
  visit([], { preview: json({ error }, status) });
  expect(await screen.findByText(title)).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Allow" })).toBeNull();
});

it("says that nobody can allow a request, without asking who is here", async () => {
  const { asked } = visit([], { link: "invalid" });
  expect(await screen.findByText("This request isn’t valid")).toBeTruthy();
  expect(asked).toEqual([]);
});
