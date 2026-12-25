import createClient, { type Client, type ClientOptions } from "openapi-fetch";

import type { components, paths } from "./generated/openapi";

export type { components, operations, paths } from "./generated/openapi";
export type SnowblocksApiClient = Client<paths>;
export type SnowblocksClientOptions = ClientOptions;
export type HealthStatus = components["schemas"]["HealthStatus"];
/**
 * What a page checks. The server also names its code, which only developers compare, and its
 * levels. The desktop app compares those before a page hears of them. A page in a browser says its
 * own instead, see `LEVEL`.
 */
export type HealthResponse = Pick<components["schemas"]["HealthResponse"], "status">;

/** `API_LEVEL` in `crates/local/src/levels.rs`, where a test compares the two. */
export const API_LEVEL = 3;
/**
 * A page that is open while the server is updated may not understand it any more. With this header
 * the server can tell, and refuses to say what is in a workspace.
 */
export const LEVEL = { "snowblocks-level": String(API_LEVEL) };

export const DEFAULT_API_HOST = "127.0.0.1";
export const DEFAULT_API_PORT = 3001;
export const DEFAULT_WEB_PORT = 5173;
export const DEFAULT_HEALTH_TIMEOUT_MS = 5_000;

const EXPECTED_HEALTH_STATUS: HealthStatus = "ok";

export type HealthCheckErrorKind =
  | "aborted"
  | "http_error"
  | "invalid_response"
  | "network_error"
  | "timeout";

export class HealthCheckError extends Error {
  readonly kind: HealthCheckErrorKind;
  readonly statusCode: number | undefined;

  constructor(
    kind: HealthCheckErrorKind,
    message: string,
    options?: {
      cause?: unknown;
      statusCode?: number | undefined;
    },
  ) {
    super(message, options?.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = "HealthCheckError";
    this.kind = kind;
    this.statusCode = options?.statusCode;
  }
}

export type ApiTargetEnv = {
  apiUrl?: string | undefined;
  host?: string | undefined;
  port?: string | number | undefined;
};

function parseTcpPort(key: string, raw: string | number | undefined, fallback: number): number {
  if (raw === undefined) return fallback;
  const port = Number(raw);
  if (!/^\d+$/.test(String(raw)) || port < 1 || port > 65_535) {
    throw new Error(key + " must be a decimal TCP port from 1 to 65535");
  }
  return port;
}

export function resolveWebPort(rawPort?: string | number): number {
  return parseTcpPort("SNOWBLOCKS_WEB_PORT", rawPort, DEFAULT_WEB_PORT);
}

export function resolveServerAddress(env: ApiTargetEnv) {
  const host = env.host ?? DEFAULT_API_HOST;
  if (host !== "127.0.0.1" && host !== "::1") {
    throw new Error("SNOWBLOCKS_HOST must be 127.0.0.1 or ::1");
  }
  const port = parseTcpPort("SNOWBLOCKS_PORT", env.port, DEFAULT_API_PORT);
  const url = new URL(`http://${host === "::1" ? "[::1]" : host}:${String(port)}`).origin;
  return { host, port, url };
}

export function resolveApiBaseUrl(env: ApiTargetEnv = {}): string {
  const server = resolveServerAddress(env);
  if (env.apiUrl === undefined) return server.url;

  // Check literal authorities first. URL alone accepts abbreviated IPs and empty ports.
  const raw = env.apiUrl;
  const local = /^https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?(?:\/[^?#\\\s]*)?$/;
  const invalid =
    "SNOWBLOCKS_API_URL must be a loopback HTTP(S) URL without credentials, query or fragment";
  if (!local.test(raw) || /\p{Cc}/u.test(raw)) throw new Error(invalid);
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(invalid);
  }
  if (url.port === "0") throw new Error(invalid);
  return url.origin + url.pathname.replace(/\/+$/, "");
}

export function createSnowblocksClient(
  baseUrl: string,
  options?: Omit<SnowblocksClientOptions, "baseUrl">,
): SnowblocksApiClient {
  return createClient<paths>({ ...options, baseUrl: resolveApiBaseUrl({ apiUrl: baseUrl }) });
}

/** For a host that validates the address and sends each request itself. */
export function createClientWith(
  baseUrl: string,
  send: (request: Request) => Promise<Response>,
): SnowblocksApiClient {
  return createClient<paths>({ baseUrl, fetch: send });
}

export type GetHealthOptions = {
  client: SnowblocksApiClient;
  signal?: AbortSignal | undefined;
  timeoutMs?: number | undefined;
};

function isJsonContentType(contentType: string | null): boolean {
  if (contentType === null) {
    return false;
  }
  const mediaType = contentType.split(";")[0]?.trim().toLowerCase() ?? "";
  return mediaType === "application/json" || mediaType.endsWith("+json");
}

function validateHealthPayload(data: HealthResponse | undefined): HealthResponse {
  if (typeof data !== "object" || data === null || Array.isArray(data)) {
    throw new HealthCheckError(
      "invalid_response",
      'Invalid health response: expected a JSON object with status "ok".',
    );
  }

  const rawStatus: unknown = data.status;
  if (rawStatus !== EXPECTED_HEALTH_STATUS) {
    throw new HealthCheckError(
      "invalid_response",
      `Invalid health response: expected status "${EXPECTED_HEALTH_STATUS}".`,
    );
  }

  return { status: EXPECTED_HEALTH_STATUS };
}

export async function getHealth(options: GetHealthOptions): Promise<HealthResponse> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_HEALTH_TIMEOUT_MS;
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    throw new Error(`timeoutMs must be a positive finite number, got ${String(timeoutMs)}`);
  }

  if (options.signal?.aborted) {
    throw new HealthCheckError("aborted", "Health check was cancelled.", {
      cause: options.signal.reason,
    });
  }

  const controller = new AbortController();
  let timedOut = false;
  let abortedByCaller = false;

  const onCallerAbort = () => {
    abortedByCaller = true;
    controller.abort(options.signal?.reason);
  };

  options.signal?.addEventListener("abort", onCallerAbort, { once: true });
  const timeoutHandle = setTimeout(() => {
    timedOut = true;
    controller.abort(new Error(`Health check timed out after ${String(timeoutMs)} ms`));
  }, timeoutMs);

  try {
    const { data, response } = await options.client.GET("/api/health", {
      cache: "no-store",
      redirect: "error",
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new HealthCheckError(
        "http_error",
        `Unexpected HTTP ${String(response.status)} from /api/health.`,
        { statusCode: response.status },
      );
    }

    const contentType = response.headers.get("content-type");
    if (!isJsonContentType(contentType)) {
      throw new HealthCheckError(
        "invalid_response",
        "Invalid health response content-type: expected JSON.",
      );
    }

    return validateHealthPayload(data);
  } catch (error) {
    if (error instanceof HealthCheckError) {
      throw error;
    }

    if (timedOut) {
      throw new HealthCheckError(
        "timeout",
        `Health check timed out after ${String(timeoutMs)} ms.`,
        { cause: error },
      );
    }

    if (abortedByCaller || options.signal?.aborted) {
      throw new HealthCheckError("aborted", "Health check was cancelled.", {
        cause: error,
      });
    }

    if (error instanceof SyntaxError) {
      throw new HealthCheckError(
        "invalid_response",
        "Invalid health response: server returned malformed JSON.",
        { cause: error },
      );
    }

    throw new HealthCheckError("network_error", "Unable to reach the Snowblocks server directly.", {
      cause: error,
    });
  } finally {
    clearTimeout(timeoutHandle);
    options.signal?.removeEventListener("abort", onCallerAbort);
  }
}

export type Readiness = components["schemas"]["Readiness"];

export const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export async function getReadiness({
  client,
  signal,
  timeoutMs = DEFAULT_HEALTH_TIMEOUT_MS,
}: GetHealthOptions): Promise<Readiness> {
  const timeout = AbortSignal.timeout(timeoutMs);
  const { data, error, response } = await client.GET("/api/readiness", {
    cache: "no-store",
    redirect: "error",
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
  if (isJsonContentType(response.headers.get("content-type"))) {
    if (response.status === 503 && error?.status === "starting") return { status: "starting" };
    if (response.status === 503 && error?.status === "needs_attention") {
      return { status: "needs_attention" };
    }
    if (response.status === 503 && error?.status === "updating") {
      return { status: "updating", database: error.database };
    }
    if (
      response.status === 200 &&
      data &&
      data.status !== "needs_attention" &&
      data.status !== "starting" &&
      data.status !== "updating" &&
      typeof data.instance_id === "string" &&
      uuid.test(data.instance_id)
    ) {
      const { status, instance_id } = data;
      if (status === "setup_required" || status === "claimed" || status === "session_ended")
        return { status, instance_id };
      if (
        (status === "resume_setup" || status === "signed_in") &&
        typeof data.account_id === "string" &&
        uuid.test(data.account_id) &&
        typeof data.username === "string" &&
        data.username &&
        typeof data.name === "string" &&
        data.name
      ) {
        const { account_id, username, name } = data;
        return { status, instance_id, account_id, username, name };
      }
    }
  }
  throw new Error("Cannot verify instance readiness.");
}
