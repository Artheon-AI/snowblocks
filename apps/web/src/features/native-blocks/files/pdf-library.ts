// The one place that knows the library for PDFs. A PDF comes from strangers, so nothing in it runs:
// no scripts, no forms, and no program made from its text. Everything the library needs comes from
// where the page comes from.
import {
  getDocument,
  PDFWorker,
  TextLayer,
  VerbosityLevel,
  version,
  type PDFDocumentProxy,
  type PDFPageProxy,
} from "pdfjs-dist/legacy/build/pdf.mjs";
// oxlint-disable-next-line import/default -- Vite makes the address, which the file itself lacks.
import workerAddress from "pdfjs-dist/legacy/build/pdf.worker.min.mjs?url";

export type { PDFDocumentProxy as PdfDocument, PDFPageProxy as PdfPage };

/** Where `pdf-tables.ts` puts them. The worker reads an address from where it is itself, so these are whole. */
const at = (folder: string) => new URL(`/assets/pdf-${version}/${folder}/`, document.baseURI).href;

export function openPdf(bytes: Uint8Array) {
  // Made here, because the library would make it from a text where an app has an address of its own,
  // as on the desktop. Our policy refuses that.
  const thread = new Worker(workerAddress, { type: "module" });
  const worker = new PDFWorker({ port: thread as unknown as null });
  const task = getDocument({
    // The library takes the bytes away from whoever hands them over.
    data: bytes.slice(),
    worker,
    cMapUrl: at("cmaps"),
    standardFontDataUrl: at("standard_fonts"),
    wasmUrl: at("wasm"),
    // Machine code would need a word in the policy. The same readers are there as scripts.
    useWasm: false,
    useWorkerFetch: false,
    disableWorkerRendering: true,
    // Ours lack some letters, such as ř in Times. A font of the machine has them, and only one of
    // those has Asian letters that are not in the file.
    useSystemFonts: true,
    enableXfa: false,
    verbosity: VerbosityLevel.ERRORS,
  });
  let isBroken = false;
  // A worker that never started also never answers.
  const broken = new Promise<never>((_, refuse) => {
    thread.addEventListener("error", () => {
      isBroken = true;
      refuse(new Error("The worker for PDFs did not start."));
    });
  });
  function end() {
    worker.destroy();
    thread.terminate();
    TextLayer.cleanup();
  }
  return {
    // Without a way to ask for a password, a PDF that has one is refused.
    document: Promise.race([task.promise, broken]),
    close: () => {
      const closed = task.destroy();
      if (isBroken) end();
      else closed.then(end, end);
    },
  };
}

export type Size = { width: number; height: number };
export function sizeOf(page: PDFPageProxy): Size {
  const { width, height } = page.getViewport({ scale: 1 });
  return { width, height };
}

/** What every browser can still hold in one picture. A phone has the smallest limit. */
const MOST_PIXELS = 2 ** 24;
const LONGEST_SIDE = 2 ** 14;

/** Draws a page as wide as it is shown, with its words over it to select, read out and copy. */
export function drawPage(page: PDFPageProxy, width: number, density: number) {
  const size = sizeOf(page);
  const scale = width / size.width;
  const [wide, high] = [size.width * scale, size.height * scale];
  const sharp = Math.min(
    density,
    Math.sqrt(MOST_PIXELS / (wide * high)),
    LONGEST_SIDE / Math.max(wide, high),
  );
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(wide * sharp));
  canvas.height = Math.max(1, Math.round(high * sharp));
  const drawing = page.render({ canvas, viewport: page.getViewport({ scale: scale * sharp }) });

  const words = document.createElement("div");
  words.className = "pdf-words";
  words.style.setProperty("--total-scale-factor", String(scale));
  const layer = new TextLayer({
    textContentSource: page.streamTextContent(),
    container: words,
    viewport: page.getViewport({ scale }),
  });
  return {
    canvas,
    words,
    drawn: drawing.promise,
    written: layer.render(),
    stop: () => {
      drawing.cancel();
      layer.cancel();
    },
  };
}

export type PdfLink = { id: string; place: Record<"left" | "top" | "width" | "height", string> } & (
  | { address: string }
  | { goesTo: string | unknown[] }
);

/** What a link may open. The library also lets others through, such as `ftp:`. */
const OPENS = ["https:", "http:", "mailto:", "tel:"];
/** Where the page has links. One that would do anything else than open an address or a page is none. */
export async function linksOf(page: PDFPageProxy): Promise<PdfLink[]> {
  const view = page.getViewport({ scale: 1 });
  const part = (value: number, whole: number) => `${String((100 * value) / whole)}%`;
  const found = (await page.getAnnotations()) as {
    id: string;
    subtype: string;
    rect: number[];
    url?: string;
    dest?: string | unknown[] | null;
  }[];
  return found.flatMap(({ id, subtype, rect, url, dest }): PdfLink[] => {
    if (subtype !== "Link" || !(url || dest)) return [];
    const [left = 0, bottom = 0, right = 0, top = 0] = rect;
    const [x1, y1] = view.convertToViewportPoint(left, bottom) as [number, number];
    const [x2, y2] = view.convertToViewportPoint(right, top) as [number, number];
    const place = {
      left: part(Math.min(x1, x2), view.width),
      top: part(Math.min(y1, y2), view.height),
      width: part(Math.abs(x2 - x1), view.width),
      height: part(Math.abs(y2 - y1), view.height),
    };
    if (url && !OPENS.includes(URL.parse(url)?.protocol ?? "")) return [];
    return url ? [{ id, place, address: url }] : dest ? [{ id, place, goesTo: dest }] : [];
  });
}

/** The page that a link inside of the PDF leads to, from 0. */
export async function pageOf(pdf: PDFDocumentProxy, goesTo: string | unknown[]) {
  const [page] = (typeof goesTo === "string" ? await pdf.getDestination(goesTo) : goesTo) ?? [];
  if (typeof page === "number") return page;
  return page && typeof page === "object"
    ? pdf.getPageIndex(page as Parameters<PDFDocumentProxy["getPageIndex"]>[0])
    : undefined;
}
