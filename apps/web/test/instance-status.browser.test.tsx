import { createSnowblocksClient } from "@snowblocks/api-client";
import { describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { SnowblocksApp } from "@/app";
import "@/styles/globals.css";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

describe("Snowblocks status screen in a real browser", () => {
  it("fits desktop and phone screens and keeps Retry usable from the keyboard after an outage", async () => {
    const targetUrl = "http://127.0.0.1:4199";
    let finishCheck!: () => void;
    const pending = new Promise<void>((resolve) => {
      finishCheck = resolve;
    });
    let down = false;

    const syntheticFetch: typeof fetch = async (input) => {
      if (down) {
        await pending;
        throw new TypeError("Failed to fetch");
      }
      if (new Request(input).url.endsWith("/api/readiness"))
        return jsonResponse({
          status: "setup_required",
          instance_id: "156c4f4a-53d7-4601-8702-c82cee7818ba",
        });
      return jsonResponse({ status: "ok" });
    };

    const apiClient = createSnowblocksClient(targetUrl, { fetch: syntheticFetch });

    await page.viewport(1280, 800);
    await render(<SnowblocksApp apiBaseUrl={targetUrl} apiClient={apiClient} initialPath="/" />);

    await expect.element(page.getByText(/set up snowblocks/i)).toBeVisible();
    await expect.element(page.getByText(targetUrl)).toBeVisible();
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);

    // Verify phone viewport layout fits cleanly without horizontal overflow.
    await page.viewport(390, 844);
    const retryButton = page.getByRole("button", { name: /retry/i });
    expect(retryButton.elements()).toHaveLength(0);
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);

    // Stop the server, and let another window say that something changed.
    down = true;
    new BroadcastChannel("snowblocks:account").postMessage("refresh");
    await expect.element(page.getByText("Checking local instance")).toBeVisible();
    finishCheck();
    await expect.element(page.getByText(/local instance unavailable/i)).toBeVisible();
    const alert = page.getByRole("alert");
    await expect.element(alert).toBeVisible();
    expect(alert.element().textContent).toMatch(/could not reach/i);

    // Retry keeps the keyboard while it asks again, and hands it on once there is an answer.
    await retryButton.click();
    await expect.element(alert).toBeVisible();
    await expect.element(retryButton).toHaveFocus();
    down = false;
    await userEvent.keyboard("{Enter}");
    const heading = page.getByRole("heading", { name: "Set up Snowblocks" });
    await expect.element(heading).toBeVisible();
    await expect.element(heading).toHaveFocus();
  });
});
