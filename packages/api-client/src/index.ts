import createClient, { type Client, type ClientOptions } from "openapi-fetch";

import type { components, paths } from "./generated/openapi";

export type { components, operations, paths } from "./generated/openapi";
export type SnowblocksApiClient = Client<paths>;
export type SnowblocksClientOptions = ClientOptions;
export type HealthStatus = components["schemas"]["HealthStatus"];
export type HealthResponse = components["schemas"]["HealthResponse"];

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

export function parseTcpPort(
  envName: string,
  raw: string | number | undefined,
  fallback: number,
): number {
  if (raw === undefined) {
    return fallback;
  }

  if (typeof raw === "number") {
    if (!Number.isInteger(raw) || raw < 1 || raw > 65_535) {
      throw new Error(`${envName} must be a TCP port between 1 and 65535, got "${String(raw)}"`);
    }
    return raw;
  }

  const trimmed = raw.trim();
  if (trimmed === "") {
    return fallback;
  }

  if (!/^\d+$/.test(trimmed)) {
    throw new Error(`${envName} must be a numeric TCP port (1..=65535), got "${raw}"`);
  }

  const port = Number(trimmed);
  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new Error(`${envName} must be a TCP port between 1 and 65535, got "${raw}"`);
  }

  return port;
}

export function resolveWebPort(rawPort?: string | number): number {
  return parseTcpPort("SNOWBLOCKS_WEB_PORT", rawPort, DEFAULT_WEB_PORT);
}

export function resolveApiBaseUrl(env: ApiTargetEnv = {}): string {
  const explicitUrl = env.apiUrl?.trim();
  if (explicitUrl) {
    let parsed: URL;
    try {
      parsed = new URL(explicitUrl);
    } catch {
      throw new Error(
        `SNOWBLOCKS_API_URL must be a valid http:// or https:// URL, got "${explicitUrl}"`,
      );
    }

    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      throw new Error(`SNOWBLOCKS_API_URL must use http:// or https://, got "${explicitUrl}"`);
    }

    const normalizedPath = parsed.pathname.replace(/\/+$/, "");
    return `${parsed.origin}${normalizedPath}`;
  }

  const rawHost = env.host?.trim();
  const host = rawHost && rawHost.length > 0 ? rawHost : DEFAULT_API_HOST;
  if (/[\s/?#]/.test(host) || host.includes("://")) {
    throw new Error(
      `SNOWBLOCKS_HOST must be a bare host or loopback IP (for example 127.0.0.1 or ::1), got "${host}"`,
    );
  }

  const port = parseTcpPort("SNOWBLOCKS_PORT", env.port, DEFAULT_API_PORT);
  const formattedHost = host.includes(":") && !host.startsWith("[") ? `[${host}]` : host;
  const candidate = `http://${formattedHost}:${String(port)}`;

  try {
    const parsed = new URL(candidate);
    return parsed.origin;
  } catch {
    throw new Error(
      `SNOWBLOCKS_HOST must be a valid host or loopback IP (for example 127.0.0.1 or ::1), got "${host}"`,
    );
  }
}

export function createSnowblocksClient(
  baseUrl: string,
  options?: Omit<SnowblocksClientOptions, "baseUrl">,
): SnowblocksApiClient {
  return createClient<paths>({ ...options, baseUrl });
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

  const status: HealthStatus = data.status;
  const rawStatus: unknown = status;
  if (rawStatus !== EXPECTED_HEALTH_STATUS) {
    throw new HealthCheckError(
      "invalid_response",
      `Invalid health response: expected status "${EXPECTED_HEALTH_STATUS}", got ${JSON.stringify(rawStatus)}.`,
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
        `Invalid health response content-type: expected JSON, got "${contentType ?? "none"}".`,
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

    const message = error instanceof Error ? error.message : String(error);
    throw new HealthCheckError("network_error", `Unable to reach Snowblocks server: ${message}`, {
      cause: error,
    });
  } finally {
    clearTimeout(timeoutHandle);
    options.signal?.removeEventListener("abort", onCallerAbort);
  }
}
