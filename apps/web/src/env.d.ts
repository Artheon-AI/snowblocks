/// <reference types="vite/client" />

declare global {
  var __SNOWBLOCKS_RUNTIME_TARGET__: import("@snowblocks/api-client").ApiTargetEnv | undefined;
}

export {};
