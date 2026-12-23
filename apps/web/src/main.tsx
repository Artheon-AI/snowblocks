import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { SnowblocksApp } from "@/app";
import { desktopPlatform } from "@/lib/desktop";
import "@/styles/globals.css";

const platform = desktopPlatform();
if (platform) document.documentElement.dataset.desktop = platform;

const systemTheme = matchMedia("(prefers-color-scheme: dark)");
function applySystemTheme() {
  document.documentElement.classList.toggle("system-dark", systemTheme.matches);
}
applySystemTheme();
systemTheme.addEventListener("change", applySystemTheme);

const rootElement = document.getElementById("root");
if (!rootElement) {
  throw new Error("Root element #root was not found in index.html");
}

createRoot(rootElement).render(
  <StrictMode>
    <SnowblocksApp />
  </StrictMode>,
);
