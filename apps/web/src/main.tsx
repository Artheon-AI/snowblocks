import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { SnowblocksApp } from "@/app";
import { desktopPlatform } from "@/lib/desktop";
import { guardDrops } from "@/lib/drops";
import { watchLinks } from "@/lib/held-link";
import "@/styles/globals.css";

watchLinks();
guardDrops();

const platform = desktopPlatform();
if (platform) document.documentElement.dataset.desktop = platform;

const rootElement = document.getElementById("root");
if (!rootElement) {
  throw new Error("Root element #root was not found in index.html");
}

createRoot(rootElement).render(
  <StrictMode>
    <SnowblocksApp />
  </StrictMode>,
);
