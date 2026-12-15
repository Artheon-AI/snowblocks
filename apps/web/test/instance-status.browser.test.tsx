import { createSnowblocksClient } from "@snowblocks/api-client";
import { describe, expect, it } from "vitest";
import { page } from "vitest/browser";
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
  it("renders without horizontal overflow at desktop and phone sizes and recovers on real Retry clicks", async () => {
    const targetUrl = "http://127.0.0.1:4199";
    let mode: "ok" | "down" = "ok";

    const syntheticFetch: typeof fetch = async () => {
      if (mode === "down") {
        throw new TypeError("Failed to fetch");
      }
      return jsonResponse({ status: "ok" });
    };

    const apiClient = createSnowblocksClient(targetUrl, { fetch: syntheticFetch });

    await page.viewport(1280, 800);
    await render(<SnowblocksApp apiBaseUrl={targetUrl} apiClient={apiClient} initialPath="/" />);

    await expect.element(page.getByText(/connected to local instance/i)).toBeVisible();
    await expect.element(page.getByText(targetUrl)).toBeVisible();
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);

    // Verify phone viewport layout fits cleanly without horizontal overflow.
    await page.viewport(390, 844);
    const retryButton = page.getByRole("button", { name: /retry/i });
    await expect.element(retryButton).toBeVisible();
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);

    // Stop server and click Retry in real Chromium.
    mode = "down";
    await retryButton.click();
    await expect.element(page.getByText(/local instance unavailable/i)).toBeVisible();
    const alert = page.getByRole("alert");
    await expect.element(alert).toBeVisible();
    expect(alert.element().textContent).toMatch(/could not reach/i);

    // Restart server and click Retry to confirm recovery.
    mode = "ok";
    await retryButton.click();
    await expect.element(page.getByText(/connected to local instance/i)).toBeVisible();
  });
});
