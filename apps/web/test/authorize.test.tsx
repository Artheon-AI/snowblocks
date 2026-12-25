import { createSnowblocksClient } from "@snowblocks/api-client";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";

import { SnowblocksApp } from "@/app";

const instance_id = "156c4f4a-53d7-4601-8702-c82cee7818ba";
const account_id = "fbcc382d-6a48-437e-83c0-f320faf88b44";
const request = {
  instance: instance_id,
  challenge: "2a8abfa8cb9906290437854193ca6bca41d4d4e26d1d454bd66a35158095e737",
  state: "00112233445566778899aabbccddeeff",
  port: "49321",
};
const code = "ffeeddccbbaa99887766554433221100";
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function visit(changes: Record<string, string>) {
  const approvals: unknown[] = [];
  const origin = window.location.origin;
  const json = (body: unknown) =>
    new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
  const client = createSnowblocksClient(origin, {
    fetch: async (input) => {
      const sent = new Request(input);
      const path = new URL(sent.url).pathname;
      if (path === "/api/health") return json({ status: "ok" });
      if (path === "/api/readiness")
        return json({
          ...{ status: "signed_in", instance_id, account_id },
          ...{ username: "alex", name: "Alex Stone" },
        });
      approvals.push({ path, body: await sent.json() });
      return json({ code });
    },
  });
  const left = vi.spyOn(window.location, "assign").mockImplementation(() => {});
  const query = new URLSearchParams({ ...request, ...changes });
  render(
    <SnowblocksApp
      apiBaseUrl={origin}
      apiClient={client}
      initialPath={"/authorize?" + String(query)}
    />,
  );
  return { approvals, left };
}

it("returns a code only to this computer after a matching approval", async () => {
  const { approvals, left } = visit({});
  expect(await screen.findByText("2A8A BFA8")).toBeTruthy();
  expect(approvals).toEqual([]);
  await userEvent.click(screen.getByRole("button", { name: "Allow" }));
  expect(approvals).toEqual([
    {
      path: "/api/client-authorization/approve",
      body: {
        actor: { instance_id, account_id },
        challenge: request.challenge,
        port: 49321,
      },
    },
  ]);
  await vi.waitFor(() => expect(left).toHaveBeenCalled());
  expect(left.mock.calls).toEqual([
    [`http://127.0.0.1:49321/callback?state=${request.state}&instance=${instance_id}&code=${code}`],
  ]);
});

it("tells the app when the person declines, without a code", async () => {
  const { approvals, left } = visit({});
  await userEvent.click(await screen.findByRole("button", { name: "Cancel" }));
  expect(approvals).toEqual([]);
  expect(left.mock.calls).toEqual([
    [
      `http://127.0.0.1:49321/callback?state=${request.state}&instance=${instance_id}&error=access_denied`,
    ],
  ]);
});

it.each([
  { port: "80" },
  { port: "49321@example.test" },
  { port: "70000" },
  { state: "short" },
  { challenge: "2A8ABFA8" },
  { instance: "office" },
])("refuses a malformed request %j", async (changes) => {
  visit(changes as Record<string, string>);
  expect(await screen.findByText(/isn’t valid/)).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Allow" })).toBeNull();
});

it("refuses to approve an app that asked for another instance", async () => {
  visit({ instance: "31108e43-d4aa-4ba6-ab61-9c76638ac3f9" });
  expect(await screen.findByText(/different instance/i)).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Allow" })).toBeNull();
});
