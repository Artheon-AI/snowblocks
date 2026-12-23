import type { components, SnowblocksApiClient } from "@snowblocks/api-client";

export type Member = components["schemas"]["Member"];
export type TeamProps = {
  client: SnowblocksApiClient;
  actor: components["schemas"]["AccountContext"];
  workspace: components["schemas"]["Workspace"];
  /** The session ended. */
  signedOut: () => void;
  /** This person's own access may have changed. */
  recheck: () => void;
};
