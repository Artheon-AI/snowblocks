import { createSnowblocksClient, getHealth, resolveApiBaseUrl } from "./index";

async function main(): Promise<void> {
  let baseUrl: string;
  try {
    baseUrl = resolveApiBaseUrl({
      apiUrl: process.env.SNOWBLOCKS_API_URL,
      host: process.env.SNOWBLOCKS_HOST,
      port: process.env.SNOWBLOCKS_PORT,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`Invalid server target: ${message}`);
    process.exitCode = 1;
    return;
  }

  const client = createSnowblocksClient(baseUrl);

  try {
    const health = await getHealth({ client });
    console.log(JSON.stringify({ baseUrl, status: health.status }));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`Health check failed against ${baseUrl}: ${message}`);
    process.exitCode = 1;
  }
}

await main();
