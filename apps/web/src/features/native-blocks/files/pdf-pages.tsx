import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { OutsideLink } from "@/components/outside";
import { useWidth } from "@/lib/narrow";

import "./pdf.css";
import {
  drawPage,
  linksOf,
  openPdf,
  pageOf,
  sizeOf,
  type PdfDocument,
  type PdfLink,
  type Size,
} from "./pdf-library";

type Props = { bytes: Uint8Array; name: string; onFailed: () => void };

/** The pages of a PDF. Only those near the ones in sight are drawn, so a long one stays light. */
export function PdfPages({ bytes, name, onFailed }: Props) {
  const failed = useRef(onFailed);
  useLayoutEffect(() => {
    failed.current = onFailed;
  });
  const [opened, setOpened] = useState<{ bytes: Uint8Array; pdf: PdfDocument; first: Size }>();
  useEffect(() => {
    let isHere = true;
    let close = () => {};
    async function open() {
      const file = openPdf(bytes);
      ({ close } = file);
      const pdf = await file.document;
      const first = sizeOf(await pdf.getPage(1));
      if (isHere) setOpened({ bytes, pdf, first });
    }
    open().catch(() => isHere && failed.current());
    return () => {
      isHere = false;
      close();
    };
  }, [bytes]);

  if (opened?.bytes !== bytes)
    return (
      <p role="status" className="sr-only">
        Loading…
      </p>
    );
  return <Pages key={opened.pdf.fingerprints[0]} {...opened} name={name} />;
}

function Pages({ pdf, first, name }: { pdf: PdfDocument; first: Size; name: string }) {
  const scroller = useRef<HTMLDivElement>(null);
  const pages = useRef<HTMLDivElement>(null);
  const width = useWidth(pages, 0);
  const density = useDensity();
  const sizes = useSizes(pdf, first);
  const near = useNear(scroller, pdf);
  const goTo = useCallback(
    async (goesTo: string | unknown[]) => {
      const index = await pageOf(pdf, goesTo);
      const page = index === undefined ? undefined : pages.current?.children[index];
      if (page && scroller.current)
        scroller.current.scrollTop +=
          page.getBoundingClientRect().top - scroller.current.getBoundingClientRect().top;
    },
    [pdf],
  );
  return (
    <div
      ref={scroller}
      role="region"
      aria-label={name}
      // The arrows and Space scroll it.
      tabIndex={0}
      className="pdf-well min-h-0 flex-1 overflow-y-auto p-(--space-4)"
    >
      <div ref={pages} className="flex flex-col gap-(--space-4)">
        {Array.from({ length: pdf.numPages }, (_, index) => (
          <Page
            key={index}
            {...{ pdf, index, width, density, goTo }}
            size={sizes[index] ?? first}
            isNear={near.has(index)}
          />
        ))}
      </div>
    </div>
  );
}

type PageProps = {
  pdf: PdfDocument;
  index: number;
  size: Size;
  isNear: boolean;
  width: number;
  density: number;
  goTo: (goesTo: string | unknown[]) => Promise<void>;
};
const Page = memo(function Page({ pdf, index, size, isNear, width, density, goTo }: PageProps) {
  const drawn = useRef<HTMLDivElement>(null);
  const [links, setLinks] = useState<PdfLink[]>([]);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const place = drawn.current;
    if (!isNear || !width || !place) return;
    let isHere = true;
    let stop = () => {};
    async function draw(into: HTMLElement) {
      const page = await pdf.getPage(index + 1);
      if (!isHere) return;
      const drawing = drawPage(page, width, density);
      ({ stop } = drawing);
      // A page without words is still a page.
      drawing.written.catch(() => {});
      await drawing.drawn;
      if (!isHere) return;
      into.replaceChildren(drawing.canvas, drawing.words);
      setFailed(false);
      const found = await linksOf(page).catch(() => []);
      if (isHere) setLinks(found);
    }
    // While somebody pulls at the width, the picture that is there is stretched.
    const wait = setTimeout(
      () => void draw(place).catch(() => isHere && setFailed(true)),
      place.childElementCount ? 150 : 0,
    );
    return () => {
      isHere = false;
      clearTimeout(wait);
      stop();
    };
  }, [pdf, index, isNear, width, density]);

  // A page far away gives back its picture, which is most of what it takes.
  useEffect(() => {
    const place = drawn.current;
    if (!isNear || !place) return;
    return () => {
      const canvas = place.querySelector("canvas");
      if (canvas) canvas.width = canvas.height = 0;
      place.replaceChildren();
      setLinks([]);
      pdf.getPage(index + 1).then(
        (page) => page.cleanup(),
        () => {},
      );
    };
  }, [pdf, index, isNear]);

  return (
    <div
      role="group"
      data-page={index}
      aria-label={`Page ${String(index + 1)} of ${String(pdf.numPages)}`}
      className="pdf-paper"
      style={{ aspectRatio: `${String(size.width)} / ${String(size.height)}` }}
    >
      <div ref={drawn} className="absolute inset-0" />
      {failed && (
        <p className="absolute inset-0 flex items-center justify-center">
          This page can’t be shown.
        </p>
      )}
      {links.map((link) => (
        <LinkPlace key={link.id} link={link} goTo={goTo} />
      ))}
    </div>
  );
});

function LinkPlace({ link, goTo }: { link: PdfLink; goTo: PageProps["goTo"] }): ReactNode {
  return (
    <span style={link.place} className="pdf-link">
      {"address" in link ? (
        <OutsideLink
          href={link.address}
          target={/^https?:/.test(link.address) ? "_blank" : "_self"}
          aria-label={link.address}
          title={link.address}
        />
      ) : (
        <button
          type="button"
          aria-label="Go to page"
          onClick={() => void goTo(link.goesTo).catch(() => {})}
        />
      )}
    </span>
  );
}

/** How many dots of the screen make one of the page. It changes with zoom and with the screen. */
function useDensity() {
  const [density, setDensity] = useState(devicePixelRatio);
  useEffect(() => {
    const screen = matchMedia(`(resolution: ${String(density)}dppx)`);
    const changed = () => setDensity(devicePixelRatio);
    screen.addEventListener("change", changed);
    return () => screen.removeEventListener("change", changed);
  }, [density]);
  return density;
}

/** All pages count as large as the first until they are read, which does not wait for anybody. */
function useSizes(pdf: PdfDocument, first: Size) {
  const [sizes, setSizes] = useState<Size[]>([first]);
  useEffect(() => {
    let isHere = true;
    async function read() {
      const found = [first];
      for (let number = 2; number <= pdf.numPages && isHere; number++) {
        // A broken page says so in its place.
        found.push(await pdf.getPage(number).then(sizeOf, () => first));
        if (isHere && (number === pdf.numPages || number % 100 === 0)) setSizes([...found]);
      }
    }
    void read();
    return () => {
      isHere = false;
    };
  }, [pdf, first]);
  return sizes;
}

/** The pages in sight, and those that are at most one screen away. */
function useNear(scroller: React.RefObject<HTMLElement | null>, pdf: PdfDocument) {
  const [near, setNear] = useState<ReadonlySet<number>>(new Set());
  useEffect(() => {
    const root = scroller.current;
    if (!root) return;
    const watch = new IntersectionObserver(
      (entries) =>
        setNear((before) => {
          const now = new Set(before);
          for (const { target, isIntersecting } of entries) {
            const index = Number((target as HTMLElement).dataset.page);
            if (isIntersecting) now.add(index);
            else now.delete(index);
          }
          return now;
        }),
      { root, rootMargin: "100% 0px" },
    );
    for (const page of root.querySelectorAll("[data-page]")) watch.observe(page);
    return () => watch.disconnect();
  }, [scroller, pdf]);
  return near;
}
