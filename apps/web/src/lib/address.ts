/** Loopback names work only on the computer that runs the instance. */
export function onlyThisComputer(address: string) {
  const { hostname } = new URL(address);
  return ["127.0.0.1", "[::1]", "localhost"].includes(hostname) || hostname.endsWith(".localhost");
}
