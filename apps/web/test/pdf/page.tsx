// A page with nothing but a PDF in it, for test/pdf.mts. Nobody gets it: it is only built there.
import { StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";

import { Pdf } from "@/features/native-blocks/files/pdf";
import "@/styles/globals.css";

function Files() {
  const [file, setFile] = useState<{ name: string; bytes: Uint8Array }>();
  async function choose(chosen?: File) {
    setFile(chosen && { name: chosen.name, bytes: new Uint8Array(await chosen.arrayBuffer()) });
  }
  return (
    <div className="mx-auto flex h-dvh max-w-3xl flex-col bg-card">
      <input
        type="file"
        aria-label="File"
        className="h-(--head-h) shrink-0"
        onChange={(event) => void choose(event.target.files?.[0])}
      />
      <div
        className="min-h-0 flex-1"
        style={{ background: "color-mix(in oklab, var(--well) 40%, transparent)" }}
      >
        {file && <Pdf {...file} />}
      </div>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Files />
  </StrictMode>,
);
