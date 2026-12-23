import type { components, SnowblocksApiClient } from "@snowblocks/api-client";

export type AccessProps = {
  actor: components["schemas"]["AccountContext"];
  client: SnowblocksApiClient;
  workspaceId: string | undefined;
  firstSetup: boolean;
  refresh: () => void;
};
