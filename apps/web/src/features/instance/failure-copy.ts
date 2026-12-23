import { HealthCheckError } from "@snowblocks/api-client";

export function describeFailure(error: unknown, local: boolean): string {
  if (!(error instanceof HealthCheckError)) return "Something went wrong. Retry in a moment.";
  if (!local) {
    if (error.kind === "network_error" || error.kind === "timeout")
      return "Could not reach this address. Check your connection, any private network it needs, and that the computer running Snowblocks is on. Then retry.";
    if (error.kind === "invalid_response")
      return "Something other than Snowblocks answered at this address. Check the address, then retry.";
    if (error.statusCode === 421)
      return "Snowblocks isn’t set up for this address. Ask the person who runs it for the right one.";
    if (error.statusCode && error.statusCode >= 502 && error.statusCode <= 504)
      return `This address answers, but Snowblocks behind it doesn’t (HTTP ${String(error.statusCode)}). Ask the person who runs it to check the server, then retry.`;
  }
  switch (error.kind) {
    case "network_error":
      return "Could not reach the server. Check that it’s running, then retry.";
    case "invalid_response":
      return "Something other than Snowblocks answered here. Check what runs at this address, then retry.";
    case "http_error":
      return `The server isn’t working (HTTP ${String(error.statusCode)}). Check it, then retry.`;
    case "timeout":
      return "The server took too long to answer. Check it, then retry.";
    case "aborted":
      return "The check was interrupted. Retry.";
  }
}
