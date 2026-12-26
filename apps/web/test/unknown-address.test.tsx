import { createClientWith } from "@snowblocks/api-client";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it } from "vitest";

import { SnowblocksApp } from "@/app";

afterEach(() => {
  cleanup();
  localStorage.clear();
});

const address = "https://north.example.test";
const instance_id = "156c4f4a-53d7-4601-8702-c82cee7818ba";
const client = createClientWith(address, (input) =>
  Promise.resolve(
    Response.json(
      (input as Request).url.endsWith("/api/health")
        ? { status: "ok" }
        : { status: "claimed", instance_id },
    ),
  ),
);

it.each(["/nowhere", "/join/nowhere", "/instances/nowhere"])(
  "leads back to Snowblocks from %s, where nothing is",
  async (initialPath) => {
    render(<SnowblocksApp apiBaseUrl={address} apiClient={client} initialPath={initialPath} />);
    await screen.findByRole("heading", { name: "Page not found" });
    await userEvent.click(screen.getByRole("link", { name: "Back to Snowblocks" }));
    await screen.findByRole("button", { name: "Sign in" });
    expect(screen.queryByText("Page not found")).toBeNull();
  },
);
