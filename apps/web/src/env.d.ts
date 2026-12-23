/// <reference types="vite/client" />

declare global {
  /** Set by the native desktop host only. */
  var __SNOWBLOCKS_DESKTOP__: "macos" | "linux" | undefined;
}

export {};
