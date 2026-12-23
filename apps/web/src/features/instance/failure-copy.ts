import { HealthCheckError } from "@snowblocks/api-client";

export function describeFailure(error: unknown, local: boolean): string {
  if (!(error instanceof HealthCheckError)) return "The health check failed unexpectedly.";
  if (!local) {
    if (error.kind === "network_error" || error.kind === "timeout")
      return "Could not reach this address. Check your connection, including any private network it needs, and that the computer running Snowblocks is awake. Then retry.";
    if (error.kind === "invalid_response")
      return "Something other than Snowblocks answered at this address. Check the address, then retry.";
    if (error.statusCode === 421)
      return "Snowblocks isn’t set up for this address. Ask the person who runs it for the right one.";
    if (error.statusCode && error.statusCode >= 502 && error.statusCode <= 504)
      return `This address answers, but Snowblocks behind it doesn’t (HTTP ${String(error.statusCode)}). Ask the person who runs it to check the server, then retry.`;
  }
  switch (error.kind) {
    case "network_error":
      return "Could not reach the server. Confirm it is running at this address, then retry.";
    case "invalid_response":
      return "The response did not match the Snowblocks health contract. Check which service is listening on this port.";
    case "http_error":
      return `Health check failed (HTTP ${String(error.statusCode)}). Confirm the server is running and retry.`;
    case "timeout":
      return "The health check timed out. Check the server and retry.";
    case "aborted":
      return "The health check was interrupted. Retry to send a fresh request.";
  }
}
