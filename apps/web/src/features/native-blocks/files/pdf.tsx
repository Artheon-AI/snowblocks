import { useEffect, useState } from "react";

import { NoPreview } from "./no-preview";
import type { PdfPages } from "./pdf-pages";

/**
 * A PDF from its bytes, page below page. It fills the place it is in and scrolls in it, on
 * the ground that the window gives it. The library
 * is large, so it only loads once somebody opens a PDF.
 */
export function Pdf({ bytes, name }: { bytes: Uint8Array; name: string }) {
  const [Pages, setPages] = useState<typeof PdfPages>();
  const [failed, setFailed] = useState<Uint8Array>();
  useEffect(() => {
    let isHere = true;
    import("./pdf-pages").then(
      (part) => isHere && setPages(() => part.PdfPages),
      () => isHere && setFailed(bytes),
    );
    return () => {
      isHere = false;
    };
  }, [bytes]);

  return (
    <div className="flex size-full min-h-0 flex-col">
      {failed === bytes ? (
        <NoPreview />
      ) : Pages ? (
        <Pages {...{ bytes, name }} onFailed={() => setFailed(bytes)} />
      ) : (
        <Opening />
      )}
    </div>
  );
}

const Opening = () => (
  <p role="status" className="sr-only">
    Loading…
  </p>
);
