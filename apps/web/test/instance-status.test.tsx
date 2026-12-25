import { createClientWith, createSnowblocksClient } from "@snowblocks/api-client";
import { onlineManager } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SnowblocksApp } from "@/app";

afterEach(() => {
  cleanup();
  localStorage.clear();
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

      if (request.url.endsWith("/api/readiness"))
        return jsonResponse({
          status: "setup_required",
          instance_id: "156c4f4a-53d7-4601-8702-c82cee7818ba",
        });
      return jsonResponse({ status: "ok" });
    };

    const apiClient = createSnowblocksClient(targetUrl, { fetch: syntheticFetch });
    render(<SnowblocksApp apiBaseUrl={targetUrl} apiClient={apiClient} initialPath="/" />);

    expect(await screen.findByText(targetUrl)).toBeTruthy();
    expect(await screen.findByText(/set up snowblocks/i)).toBeTruthy();
    expect(observedRequests).toEqual([
      { url: `${targetUrl}/api/health`, cache: "no-store" },
      { url: `${targetUrl}/api/readiness`, cache: "no-store" },
    ]);

    // Simulate stopping only the Rust server while the client stays open.
    mode = "down";
    // Nothing is wrong yet, so there is nothing to retry. Coming back to the page asks again.
    expect(screen.queryByRole("button", { name: "Retry" })).toBeNull();
    window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true }));

    expect(await screen.findByText(/local instance unavailable/i)).toBeTruthy();
    expect(screen.queryByText(/set up snowblocks/i)).toBeNull();
    expect(screen.getByRole("alert").textContent).toMatch(/could not reach/i);
    expect(observedRequests).toHaveLength(3);

    // Simulate restarting the Rust server and clicking Retry to recover.
    mode = "ok";
    await user.click(screen.getByRole("button", { name: /retry|check again/i }));

    expect(await screen.findByText(/set up snowblocks/i)).toBeTruthy();
    expect(screen.queryByText(/local instance unavailable/i)).toBeNull();
    expect(observedRequests).toHaveLength(5);
    expect(observedRequests.every((req) => req.cache === "no-store")).toBe(true);
  });

  it.each([
    ["down", /could not reach this address.*private network.*is on/i],
    [502, /snowblocks behind it doesn’t \(HTTP 502\)/i],
    [421, /isn’t set up for this address/i],
    ["other", /something other than snowblocks answered/i],
  ] as const)("explains a remote address that fails (%s)", async (failure, guidance) => {
    const targetUrl = "https://north.example.test";
    const apiClient = createClientWith(targetUrl, async () => {
      if (failure === "down") throw new TypeError("Failed to fetch");
      return failure === "other"
        ? jsonResponse({ other: true })
        : new Response("", { status: failure });
    });
    render(<SnowblocksApp apiBaseUrl={targetUrl} apiClient={apiClient} initialPath="/" />);
    expect(await screen.findByText("Instance unavailable")).toBeTruthy();
    expect(screen.queryByText(/local instance/i)).toBeNull();
    expect(screen.getByRole("alert").textContent).toMatch(guidance);
  });

  it("rejects HTTP 200 responses from a non-Snowblocks server visibly", async () => {
    const targetUrl = "http://127.0.0.1:4124";
    const syntheticFetch: typeof fetch = async () => jsonResponse({ other: true }, 200);
    const apiClient = createSnowblocksClient(targetUrl, { fetch: syntheticFetch });

    render(<SnowblocksApp apiBaseUrl={targetUrl} apiClient={apiClient} initialPath="/" />);

    expect(await screen.findByText(/local instance unavailable/i)).toBeTruthy();
    expect(screen.queryByText(/set up snowblocks/i)).toBeNull();
    expect(screen.getByRole("alert").textContent).toMatch(
      /something other than snowblocks answered/i,
    );
  });

  it("reports HTTP errors visibly instead of showing connected", async () => {
    const targetUrl = "http://127.0.0.1:4125";
    const syntheticFetch: typeof fetch = async () => jsonResponse({ status: "ok" }, 503);
    const apiClient = createSnowblocksClient(targetUrl, { fetch: syntheticFetch });

    render(<SnowblocksApp apiBaseUrl={targetUrl} apiClient={apiClient} initialPath="/" />);

    await waitFor(() => {
      expect(screen.getByText(/local instance unavailable/i)).toBeTruthy();
    });
    expect(screen.getByRole("alert").textContent).toMatch(/503.*retry/i);
  });

  it.each([
    [503, { status: "needs_attention" }],
    [200, { status: "setup_required", instance_id: "invalid" }],
    [503, { status: "setup_required", instance_id: "156c4f4a-53d7-4601-8702-c82cee7818ba" }],
  ] as const)(
    "keeps a reachable server separate from an unready instance (%i)",
    async (code, payload) => {
      const targetUrl = "http://127.0.0.1:4141";
      const apiClient = createSnowblocksClient(targetUrl, {
        fetch: async (input) =>
          new Request(input).url.endsWith("/api/health")
            ? jsonResponse({ status: "ok" })
            : jsonResponse(payload, code),
      });
      render(<SnowblocksApp apiBaseUrl={targetUrl} apiClient={apiClient} initialPath="/" />);
      expect(await screen.findByText("Server reachable")).toBeTruthy();
      expect(screen.getByRole("alert").textContent).toMatch(/operator/i);
      expect(screen.queryByText(/set up snowblocks/i)).toBeNull();
    },
  );

  it.each([
    ["Starting instance", { status: "starting" }],
    ["Updating instance", { status: "updating", database: "ready" }],
  ])("keeps checking until setup is available: %s", async (said, status) => {
    const targetUrl = "http://127.0.0.1:4142";
    let starting = true;
    const apiClient = createSnowblocksClient(targetUrl, {
      fetch: async (input) => {
        if (new Request(input).url.endsWith("/api/health")) return jsonResponse({ status: "ok" });
        return starting
          ? jsonResponse(status, 503)
          : jsonResponse({
              status: "setup_required",
              instance_id: "156c4f4a-53d7-4601-8702-c82cee7818ba",
            });
      },
    });
    render(<SnowblocksApp apiBaseUrl={targetUrl} apiClient={apiClient} initialPath="/" />);
    expect(await screen.findByText(said)).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    starting = false;
    expect(await screen.findByText("Set up Snowblocks", {}, { timeout: 3000 })).toBeTruthy();
  });

  it("says to wait when the proxy limits attempts to set up", async () => {
    const user = userEvent.setup();
    const targetUrl = "http://127.0.0.1:4143";
    const apiClient = createSnowblocksClient(targetUrl, {
      fetch: async (input) => {
        const { url } = new Request(input);
        if (url.endsWith("/api/health")) return jsonResponse({ status: "ok" });
        // What `docs/accounts.md` lets a proxy answer.
        if (url.endsWith("/api/claim")) return jsonResponse({ error: "rate_limited" }, 429);
        return jsonResponse({
          status: "setup_required",
          instance_id: "156c4f4a-53d7-4601-8702-c82cee7818ba",
        });
      },
    });
    render(<SnowblocksApp apiBaseUrl={targetUrl} apiClient={apiClient} initialPath="/" />);
    await user.type(await screen.findByLabelText("Setup code"), "synthetic-code");
    await user.click(screen.getByRole("button", { name: "Create account" }));
    expect((await screen.findByRole("alert")).textContent).toBe(
      "Too many attempts. Wait a minute and try again.",
    );
  });

  it("always talks to its own origin in a browser", async () => {
    const requests: string[] = [];
    vi.stubGlobal("fetch", async (input: Request) => {
      requests.push(new URL(input.url).origin);
      return jsonResponse({ status: "ok" });
    });
    Object.assign(globalThis, { __SNOWBLOCKS_RUNTIME_TARGET__: { port: "4199" } });
    try {
      render(<SnowblocksApp initialPath="/" />);
      await screen.findByText("Server reachable");
      expect(new Set(requests)).toEqual(new Set([window.location.origin]));
    } finally {
      Reflect.deleteProperty(globalThis, "__SNOWBLOCKS_RUNTIME_TARGET__");
      vi.unstubAllGlobals();
    }
  });
});

describe("Workspace links", () => {
  const instance_id = "156c4f4a-53d7-4601-8702-c82cee7818ba";
  const account_id = "fbcc382d-6a48-437e-83c0-f320faf88b44";
  const workspace_id = "6996da09-2518-42ce-ab65-2e60e89d2fe5";

  const person = { username: "alex", name: "Alex Stone" };
  const listed = {
    workspace_id,
    membership_id: "0d0f7a52-3c39-4a43-9a7e-1d1ee0a7c8b1",
    name: "North",
    role: "viewer",
  };

  function visit(instance: string, workspace: string) {
    const requests: { path: string; body: unknown }[] = [];
    const origin = window.location.origin;
    const client = createSnowblocksClient(origin, {
      fetch: async (input) => {
        const request = new Request(input);
        const path = new URL(request.url).pathname;
        if (path === "/api/health") return jsonResponse({ status: "ok" });
        if (path === "/api/readiness")
          return jsonResponse({
            ...{ status: "signed_in", instance_id, account_id },
            ...person,
          });
        if (path === "/api/sessions") return jsonResponse([]);
        if (path === "/api/account")
          return jsonResponse({ ...person, email: "alex@example.test", events: [] });
        requests.push({ path, body: await request.json() });
        if (path === "/api/workspaces")
          return jsonResponse({ person, can_create: false, workspaces: [listed] });
        return jsonResponse({ error: "forbidden" }, 403);
      },
    });
    render(
      <SnowblocksApp
        apiBaseUrl={origin}
        apiClient={client}
        initialPath={`/instances/${instance}/workspaces/${workspace}`}
      />,
    );
    return requests;
  }

  it.each([
    [instance_id, "North"],
    ["31108e43-d4aa-4ba6-ab61-9c76638ac3f9", workspace_id],
  ])(
    "rejects foreign instances and names before sending a workspace request",
    async (instance, workspace) => {
      const requests = visit(instance, workspace);
      expect(await screen.findByText("Workspace unavailable")).toBeTruthy();
      expect(requests).toEqual([]);
    },
  );

  it("warns about a replaced installation on a workspace link too", async () => {
    localStorage.setItem("snowblocks:instance", "31108e43-d4aa-4ba6-ab61-9c76638ac3f9");
    const requests = visit("31108e43-d4aa-4ba6-ab61-9c76638ac3f9", workspace_id);
    expect(await screen.findByText(/now serves a different instance/i)).toBeTruthy();
    expect(screen.queryByText("Workspace unavailable")).toBeNull();
    expect(requests).toEqual([]);
  });

  it("binds a direct link to the current account and membership and refuses a denied destination", async () => {
    const requests = visit(instance_id, workspace_id);
    expect(await screen.findByText("Workspace unavailable")).toBeTruthy();
    expect(requests).toEqual([
      {
        path: "/api/workspaces",
        body: { instance_id, account_id },
      },
      {
        path: `/api/workspaces/${workspace_id}/open`,
        body: {
          actor: { instance_id, account_id },
          workspace_id,
          membership_id: listed.membership_id,
        },
      },
    ]);
  });
});
