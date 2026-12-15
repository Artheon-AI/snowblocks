import { createSnowblocksClient, getHealth } from "./index";

function resolveBaseUrl(): string {
  const explicitUrl = process.env.SNOWBLOCKS_API_URL?.trim();
  if (explicitUrl) {
    return explicitUrl;
  }

  const host = process.env.SNOWBLOCKS_HOST?.trim() || "127.0.0.1";
  const port = process.env.SNOWBLOCKS_PORT?.trim() || "3001";
  if (!/^\d+$/.test(port)) {
    throw new Error(`SNOWBLOCKS_PORT must be a numeric TCP port, got "${port}"`);
  }

  const formattedHost = host.includes(":") && !host.startsWith("[") ? `[${host}]` : host;
  return `http://${formattedHost}:${port}`;
}

async function main(): Promise<void> {
  let baseUrl: string;
  try {
    baseUrl = resolveBaseUrl();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`Invalid server target: ${message}`);
    process.exitCode = 1;
    return;
  }

  const client = createSnowblocksClient(baseUrl);

  try {
    const { data, response } = await getHealth({ client });
    if (!response.ok || data === undefined) {
      console.error(
        `Health check failed against ${baseUrl}: unexpected HTTP ${String(response.status)}`,
      );
      process.exitCode = 1;
      return;
    }

    console.log(JSON.stringify({ baseUrl, status: data.status }));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`Health check failed against ${baseUrl}: ${message}`);
    process.exitCode = 1;
  }
}

await main();
