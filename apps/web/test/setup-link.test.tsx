import { createClientWith } from "@snowblocks/api-client";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it } from "vitest";

import { SnowblocksApp } from "@/app";
import { setups } from "@/lib/held-link";

afterEach(() => {
  cleanup();
  localStorage.clear();
  setups.hold(undefined);
});

const address = "https://north.example.test";
const here = "156c4f4a-53d7-4601-8702-c82cee7818ba";
const elsewhere = "31108e43-d4aa-4ba6-ab61-9c76638ac3f9";
const link = (secret: string, instance = here) => ({ address, instance, id: 0, secret });

/** The page of a setup link, at an instance in this state. It takes only the code `good`. */
function open(status: "setup_required" | "claimed") {
  const codes: string[] = [];
  const client = createClientWith(address, async (input) => {
    const request = input as Request;
    if (request.url.endsWith("/api/health")) return Response.json({ status: "ok" });
    if (request.url.endsWith("/api/readiness")) return Response.json({ status, instance_id: here });
    codes.push(((await request.json()) as { code: string }).code);
    return Response.json({ error: "invalid_code" }, { status: 403 });
  });
  render(<SnowblocksApp apiBaseUrl={address} apiClient={client} initialPath="/setup" />);
  return codes;
}

it("uses the code of a newer link after an earlier one was refused", async () => {
  setups.hold(link("old"));
  const codes = open("setup_required");
  const create = await screen.findByRole("button", { name: "Create account" });
  expect(screen.queryByLabelText("Setup code")).toBeNull();
  await userEvent.click(create);
  await screen.findByLabelText("Setup code");
  act(() => setups.hold(link("new")));
  expect(screen.queryByLabelText("Setup code")).toBeNull();
  await userEvent.click(create);
  await screen.findByLabelText("Setup code");
  expect(codes).toEqual(["old", "new"]);
});

it("begins at the first thing to type, which is the code if no link brought it", async () => {
  open("setup_required");
  const code = await screen.findByLabelText("Setup code");
  await waitFor(() => expect(document.activeElement).toBe(code));
  act(() => setups.hold(link("code")));
  await screen.findByRole("heading", { name: "Create your account" });
  await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText("Username")));
});

it("offers to join only where somebody could have been invited", async () => {
  open("setup_required");
  await screen.findByLabelText("Setup code");
  expect(screen.queryByRole("link", { name: /^Join/ })).toBeNull();
  cleanup();
  open("claimed");
  await screen.findByRole("link", { name: "Join or create a workspace" });
});

it("never sends someone with a link for another instance to the sign-in of this one", async () => {
  setups.hold(link("code", elsewhere));
  open("claimed");
  await screen.findByText("This setup link is for another Snowblocks");
  expect(screen.queryByLabelText("Password")).toBeNull();
  await userEvent.click(screen.getByRole("button", { name: "Stay here" }));
  await screen.findByLabelText("Password");
  expect(screen.queryByText(/set up already/)).toBeNull();
});
