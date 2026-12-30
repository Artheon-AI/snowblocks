import { createSnowblocksClient } from "@snowblocks/api-client";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { expect } from "vitest";

import { SnowblocksApp } from "@/app";
// The app loads this once it is needed. Compiling it takes longer than a test waits when the
// checkout is new and the machine is busy.
import "@/features/shell/station";
import { wide } from "../viewport";
import { address, Instance, instance_id, north } from "./instance";

/** A new instance, and a browser that can open it. */
export function prepare() {
  Object.defineProperty(navigator, "locks", {
    configurable: true,
    value: { request: (_: string, __: object, run: (lock: object) => unknown) => run({}) },
  });
  return new Instance();
}

/** Leave nothing of this test to the next one. */
export function leave() {
  cleanup();
  wide(1024);
  localStorage.clear();
  sessionStorage.clear();
}

/** Open the app at a page of North, or at another address. */
export function openApp(
  instance: Instance,
  page = "",
  initialPath = `/instances/${instance_id}/workspaces/${north.workspace_id}${page && `?page=${page}`}`,
) {
  const apiClient = createSnowblocksClient(address, { fetch: instance.fetch });
  render(<SnowblocksApp {...{ apiClient, initialPath }} apiBaseUrl={address} />);
  return userEvent.setup();
}

export const button = (name: string | RegExp) => screen.findByRole("button", { name });
export const item = (name: string | RegExp) => screen.findByRole("menuitem", { name });

export const title = (name: string) => screen.findByRole("heading", { name });
export const menu = async (user: UserEvent) => {
  await user.click(await button("Open navigation"));
  return within(await screen.findByRole("dialog", { name: "Navigation" }));
};

export const closed = () => waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
export const settled = () => new Promise((resolve) => setTimeout(resolve, 100));

export const inSettings = async (user: UserEvent, ...pages: string[]) => {
  await user.click(await button("Settings"));
  const settings = within(await screen.findByRole("dialog", { name: "Settings" }));
  for (const name of pages) await user.click(await settings.findByRole("button", { name }));
  return settings;
};
