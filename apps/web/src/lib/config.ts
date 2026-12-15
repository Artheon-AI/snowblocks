import { resolveApiBaseUrl, type ApiTargetEnv } from "@snowblocks/api-client";

export function resolveClientApiBaseUrl(override?: ApiTargetEnv): string {
  const configured =
    override ?? (typeof __SNOWBLOCKS_TARGET_ENV__ !== "undefined" ? __SNOWBLOCKS_TARGET_ENV__ : {});
  return resolveApiBaseUrl(configured);
}
