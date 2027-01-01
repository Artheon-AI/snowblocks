import { createSnowblocksClient, type components } from "@snowblocks/api-client";
import { QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { VersionNotice } from "@/features/version/version-notice";
import { VersionSettings } from "@/features/version/version-settings";
import { newCache } from "@/lib/query-cache";

type Version = components["schemas"]["VersionState"];
const actor = {
  instance_id: "156c4f4a-53d7-4601-8702-c82cee7818ba",
  account_id: "fbcc382d-6a48-437e-83c0-f320faf88b44",
};
const newest = {
  version: "0.2.0",
  notes: ["Accounts have <b>names</b> and photos."],
  page: "https://releases.example/tag/v0.2.0",
};
const why = { error: "too_little_space", message: "The disk is full.", next: "Make room on it." };
let version: Version;
/** What the instance was asked for, with what was sent beside who asks. */
let asked: [string, object][];
let refusal: { path: string; error: string; status: number } | undefined;

beforeEach(() => {
  version = {
    ...{ running: "0.1.0", updated_by: "service", daily: true, updating: false },
    ...{ newest: null, last: null, notice: null },
  };
  asked = [];
  refusal = undefined;
});
afterEach(cleanup);

const reply = (body: unknown, status = 200) =>
  new Response(status === 204 ? null : JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
const client = createSnowblocksClient("http://127.0.0.1:4123", {
  fetch: async (input) => {
    const request = new Request(input);
    const path = new URL(request.url).pathname.replace("/api/", "");
    const { actor: by, ...rest } = (await request.json()) as { actor: object };
    expect(by).toEqual(actor);
    if (path !== "version") asked.push([path, rest]);
    if (refusal?.path === path) return reply({ error: refusal.error }, refusal.status);
    if (path === "version/update") version = { ...version, updating: true };
    if (path === "version/daily") version = { ...version, ...(rest as { daily: boolean }) };
    if (path === "version/dismiss") version = { ...version, notice: null };
    return path === "version" || path === "version/check" ? reply(version) : reply(null, 204);
  },
});
const props = { client, actor, signedOut: vi.fn(), recheck: vi.fn() };
function settings() {
  render(
    <QueryClientProvider client={newCache()}>
      <VersionSettings {...props} />
    </QueryClientProvider>,
  );
  return userEvent.setup();
}
const button = (name: string) => screen.findByRole("button", { name });

it("asks once before an update, and then says that Snowblocks goes away", async () => {
  version = { ...version, newest };
  const user = settings();
  await screen.findByText("0.2.0 is available");
  expect(screen.getByRole("link", { name: "What’s new" }).getAttribute("href")).toBe(newest.page);
  await user.click(await button("Update"));
  await screen.findByRole("alertdialog", { name: "Update to 0.2.0?" });
  await user.click(await button("Cancel"));
  expect(asked).toEqual([]);
  await user.click(await button("Update"));
  await screen.findByRole("alertdialog");
  await user.click(await button("Update"));
  await screen.findByText("Updating to 0.2.0. Snowblocks is away for about a minute.");
  expect(asked).toEqual([["version/update", {}]]);
  expect(screen.queryByRole("button", { name: "Update" })).toBeNull();
});

it("says why an update did not work and which version runs, and tries again", async () => {
  const last = { from: "0.1.0", to: "0.2.0", began: 1, problem: why };
  version = { ...version, newest, last: { ...last, ended: "returned" } };
  settings();
  await screen.findByText(
    "The update to 0.2.0 didn’t work, so 0.1.0 runs again. Nothing was lost. The disk is full. Make room on it.",
  );
  await button("Try again");
  cleanup();
  version = { ...version, last: { ...last, ended: "failed" } };
  settings();
  await screen.findByText(/so 0\.1\.0 still runs\. The disk is full\./);
});

it("has the commands and no button where only the Compose file can update", async () => {
  version = { ...version, newest, updated_by: "compose" };
  settings();
  await screen.findByText("Run where your compose file is");
  expect(screen.getByText(/docker compose pull/).textContent).toBe(
    "docker compose pull\ndocker compose up --detach --wait",
  );
  expect(screen.queryByRole("button", { name: "Update" })).toBeNull();
});

it("looks for a newer version now, or never by itself, and says when nobody answered", async () => {
  const user = settings();
  // Nobody looked yet, so nobody knows.
  await screen.findByText("No newer version is known");
  await user.click(await button("Check now"));
  await screen.findByText("Up to date, checked just now");
  refusal = { path: "version/check", error: "no_releases", status: 409 };
  await user.click(await button("Check now"));
  expect((await screen.findByRole("alert")).textContent).toMatch(/could not reach GitHub/);
  await user.click(screen.getByRole("switch", { name: "Check once a day" }));
  await waitFor(() => expect(asked.at(-1)).toEqual(["version/daily", { daily: false }]));
  await waitFor(() =>
    expect(screen.getByRole("switch").getAttribute("aria-checked")).toBe("false"),
  );
});

it("hands on the keyboard when a look finds a version and its button goes", async () => {
  settings();
  const check = await button("Check now");
  version = { ...version, newest };
  check.focus();
  await userEvent.keyboard("{Enter}");
  await button("Update");
  expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Version" }));
});

it("offers nothing where Snowblocks did not come from a release", async () => {
  version = { ...version, updated_by: "nobody" };
  settings();
  await screen.findByText("Snowblocks 0.1.0");
  expect(screen.queryByRole("button")).toBeNull();
  expect(screen.queryByRole("switch")).toBeNull();
});

it("tells an administrator once about a version, and why settings are worth a look", async () => {
  version = { ...version, newest, notice: "available 0.2.0" };
  const [open, leave] = [vi.fn(), vi.fn()];
  render(
    <QueryClientProvider client={newCache()}>
      <VersionNotice {...{ ...props, open, leave }} />
    </QueryClientProvider>,
  );
  await screen.findByText("Snowblocks 0.2.0 is available");
  (await button("Not now")).focus();
  await userEvent.keyboard("{Enter}");
  await waitFor(() => expect(screen.queryByRole("region")).toBeNull());
  expect(leave).toHaveBeenCalledOnce();
  expect(asked).toEqual([["version/dismiss", { notice: "available 0.2.0" }]]);
  expect(open).not.toHaveBeenCalled();
});

it("says why no files are taken, and nothing while all is well", async () => {
  settings();
  await screen.findByText("Snowblocks 0.1.0");
  expect(screen.queryByText("Files can’t be added")).toBeNull();
  cleanup();
  const advice = "The folder of files is read only. Give the server write access.";
  version = { ...version, files: { reason: "read_only", advice } };
  settings();
  await screen.findByText("Files can’t be added");
  expect(screen.getByRole("alert").textContent).toBe(advice);
});
