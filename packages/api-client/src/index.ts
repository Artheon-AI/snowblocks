import createClient, { type Client, type ClientOptions } from "openapi-fetch";

import type { components, operations, paths } from "./generated/openapi";

export type { components, operations, paths } from "./generated/openapi";
export type SnowblocksApiClient = Client<paths>;
export type SnowblocksClientOptions = ClientOptions;
export type HealthStatus = components["schemas"]["HealthStatus"];
export type HealthResponse = components["schemas"]["HealthResponse"];

export function createSnowblocksClient(
  baseUrl: string,
  options?: Omit<SnowblocksClientOptions, "baseUrl">,
): SnowblocksApiClient {
  return createClient<paths>({ ...options, baseUrl });
}

export function getHealth(options: { client: SnowblocksApiClient }) {
  return options.client.GET("/api/health");
}
