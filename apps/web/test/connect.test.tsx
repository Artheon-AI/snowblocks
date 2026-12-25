import { createSnowblocksClient } from "@snowblocks/api-client";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it } from "vitest";

import { SnowblocksApp } from "@/app";

const actor = {
  instance_id: "156c4f4a-53d7-4601-8702-c82cee7818ba",
  account_id: "fbcc382d-6a48-437e-83c0-f320faf88b44",
};
const request = "00112233445566778899aabbccddeeff";
afterEach(cleanup);

/** Open the link of a terminal. `replies` are what the instance says to each answer, in turn. */
function visit(replies: (Response | "lost")[] = [], preview?: Response) {
  const answers: unknown[] = [];
  const origin = window.location.origin;
  const client = createSnowblocksClient(origin, {
    fetch: async (input) => {
      const sent = new Request(input);
      const path = new URL(sent.url).pathname;
      if (path === "/api/health") return json({ status: "ok" });
      if (path === "/api/readiness")
        return json({ status: "signed_in", ...actor, username: "alex", name: "Alex Stone" });
      const body: unknown = await sent.json();
      if (path === "/api/terminal-sign-in/preview") {
        expect(body).toEqual({ actor, request });
        return (
          preview ??
          json({ code: "BXKR-PMTW", name: "aspen-vps", expires_at: "2030-01-01T00:00:00.000Z" })
        );
      }
      expect(path).toBe("/api/terminal-sign-in/answer");
      answers.push(body);
      const reply = replies.shift()!;
      if (reply === "lost") throw new TypeError("Failed to fetch");
      return reply;
    },
  });
  render(
    <SnowblocksApp apiBaseUrl={origin} apiClient={client} initialPath={`/connect/${request}`} />,
  );
  return answers;
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const done = () => new Response(null, { status: 204 });
const press = async (name: string) => userEvent.click(await screen.findByRole("button", { name }));

it("shows what asks and answers only when someone chooses", async () => {
  const answers = visit([done()]);
  expect(await screen.findByText("BXKR-PMTW")).toBeTruthy();
  expect(screen.getByText(/calls itself/).textContent).toBe(
    `A terminal that calls itself aspen-vps wants to use ${window.location.host} as Alex Stone (alex).`,
  );
  expect(answers).toEqual([]);
  await press("Allow");
  expect(await screen.findByText("You allowed it")).toBeTruthy();
  expect(answers).toEqual([{ actor, request, allow: true }]);
});

it("refuses a terminal", async () => {
  const answers = visit([done()]);
  await press("Don’t allow");
  expect(await screen.findByText("Nobody was signed in")).toBeTruthy();
  expect(answers).toEqual([{ actor, request, allow: false }]);
});

it("keeps the question when nobody knows whether the answer arrived", async () => {
  const answers = visit(["lost", done()]);
  await press("Allow");
  expect(await screen.findByText(/Could not confirm your answer/)).toBeTruthy();
  await press("Allow");
  expect(await screen.findByText("You allowed it")).toBeTruthy();
  expect(answers).toHaveLength(2);
});

it.each([
  ["sign_in_unknown", 404, "This sign-in link isn’t valid"],
  ["sign_in_used", 410, "This link was already used"],
  ["sign_in_refused", 410, "This sign-in was refused"],
  ["sign_in_expired", 410, "This link has expired"],
  ["rate_limited", 429, "Too many attempts"],
] as const)("says why a link asks for nothing: %s", async (error, status, title) => {
  visit([], json({ error }, status));
  expect(await screen.findByText(title)).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Allow" })).toBeNull();
});

it("says that the time ran out while someone looked", async () => {
  visit([json({ error: "sign_in_expired" }, 410)]);
  await press("Allow");
  expect(await screen.findByText("This link has expired")).toBeTruthy();
});
