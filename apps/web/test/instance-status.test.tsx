import { createSnowblocksClient } from "@snowblocks/api-client";
import { onlineManager } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";

import { SnowblocksApp } from "@/app";
import { resolveClientApiBaseUrl } from "@/lib/config";

afterEach(() => {
  cleanup();
  onlineManager.setOnline(true);
});

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

describe("Snowblocks local instance status screen", () => {
  it("checks loopback and retries after a server outage even without internet", async () => {
    onlineManager.setOnline(false);
    const user = userEvent.setup();
    const targetUrl = "http://127.0.0.1:4123";
    let mode: "ok" | "down" = "ok";
    const observedRequests: Array<{ url: string; cache: RequestCache | undefined }> = [];

    const syntheticFetch: typeof fetch = async (input, init) => {
      const request = input instanceof Request ? input : new Request(input, init);
      observedRequests.push({
        url: request.url,
        cache: init?.cache ?? request.cache,
      });

      if (mode === "down") {
        throw new TypeError("Failed to fetch");
      }

      return jsonResponse({ status: "ok" });
    };

    const apiClient = createSnowblocksClient(targetUrl, { fetch: syntheticFetch });
    render(<SnowblocksApp apiBaseUrl={targetUrl} apiClient={apiClient} initialPath="/" />);

    expect(await screen.findByText(targetUrl)).toBeTruthy();
    expect(await screen.findByText(/connected to local instance/i)).toBeTruthy();
    expect(observedRequests).toEqual([{ url: `${targetUrl}/api/health`, cache: "no-store" }]);

    // Simulate stopping only the Rust server while the client stays open.
    mode = "down";
    await user.click(screen.getByRole("button", { name: /retry|check again/i }));

    expect(await screen.findByText(/local instance unavailable/i)).toBeTruthy();
    expect(screen.queryByText(/connected to local instance/i)).toBeNull();
    expect(screen.getByRole("alert").textContent).toMatch(/could not reach/i);
    expect(observedRequests).toHaveLength(2);

    // Simulate restarting the Rust server and clicking Retry to recover.
    mode = "ok";
    await user.click(screen.getByRole("button", { name: /retry|check again/i }));

    expect(await screen.findByText(/connected to local instance/i)).toBeTruthy();
    expect(screen.queryByText(/local instance unavailable/i)).toBeNull();
    expect(observedRequests).toHaveLength(3);
    expect(observedRequests.every((req) => req.cache === "no-store")).toBe(true);
  });

  it("rejects HTTP 200 responses from a non-Snowblocks server visibly", async () => {
    const targetUrl = "http://127.0.0.1:4124";
    const syntheticFetch: typeof fetch = async () => jsonResponse({ other: true }, 200);
    const apiClient = createSnowblocksClient(targetUrl, { fetch: syntheticFetch });

    render(<SnowblocksApp apiBaseUrl={targetUrl} apiClient={apiClient} initialPath="/" />);

    expect(await screen.findByText(/local instance unavailable/i)).toBeTruthy();
    expect(screen.queryByText(/connected to local instance/i)).toBeNull();
    expect(screen.getByRole("alert").textContent).toMatch(/health contract|unexpected|invalid/i);
  });

  it("reports HTTP errors visibly instead of showing connected", async () => {
    const targetUrl = "http://127.0.0.1:4125";
    const syntheticFetch: typeof fetch = async () => jsonResponse({ status: "ok" }, 503);
    const apiClient = createSnowblocksClient(targetUrl, { fetch: syntheticFetch });

    render(<SnowblocksApp apiBaseUrl={targetUrl} apiClient={apiClient} initialPath="/" />);

    await waitFor(() => {
      expect(screen.getByText(/local instance unavailable/i)).toBeTruthy();
    });
    expect(screen.getByRole("alert").textContent).toMatch(/503/);
  });

  it("uses runtime target injected by the desktop host for non-default ports", () => {
    const runtimeHolder = globalThis as {
      __SNOWBLOCKS_RUNTIME_TARGET__?: { apiUrl?: string };
    };
    const previous = runtimeHolder.__SNOWBLOCKS_RUNTIME_TARGET__;

    try {
      runtimeHolder.__SNOWBLOCKS_RUNTIME_TARGET__ = { apiUrl: "http://127.0.0.1:4199" };
      expect(resolveClientApiBaseUrl()).toBe("http://127.0.0.1:4199");

      expect(resolveClientApiBaseUrl({ host: "127.0.0.1", port: 4200 })).toBe(
        "http://127.0.0.1:4200",
      );
    } finally {
      if (previous === undefined) {
        delete runtimeHolder.__SNOWBLOCKS_RUNTIME_TARGET__;
      } else {
        runtimeHolder.__SNOWBLOCKS_RUNTIME_TARGET__ = previous;
      }
    }
  });
});
