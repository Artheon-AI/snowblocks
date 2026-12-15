import { resolveApiBaseUrl, type ApiTargetEnv } from "@snowblocks/api-client";

function readRuntimeTargetEnv(): ApiTargetEnv | undefined {
  return globalThis.__SNOWBLOCKS_RUNTIME_TARGET__;
}

export function resolveClientApiBaseUrl(override?: ApiTargetEnv): string {
  const configured =
    override ??
    readRuntimeTargetEnv() ??
    (typeof __SNOWBLOCKS_TARGET_ENV__ !== "undefined" ? __SNOWBLOCKS_TARGET_ENV__ : {});
  return resolveApiBaseUrl(configured);
}
