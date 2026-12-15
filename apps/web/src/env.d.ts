/// <reference types="vite/client" />

declare global {
  const __SNOWBLOCKS_TARGET_ENV__:
    | import("@snowblocks/api-client").ApiTargetEnv
    | undefined;

  var __SNOWBLOCKS_RUNTIME_TARGET__:
    | import("@snowblocks/api-client").ApiTargetEnv
    | undefined;
}

export {};
