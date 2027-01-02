// PDFs that a test can write by hand. `letters.pdf` and `scans.pdf` beside this were made for these
// tests too, with a program, because they hold fonts and pictures:
//   letters.pdf  Left a text, right the outlines of the same letters, which need no font. From above:
//                Czech in a font that is in the file, Czech in Helvetica, which is not, Japanese in a
//                font in the file that needs a character table, and Japanese in a font that is not
//                there. Then Czech in Times, and a red, a green and a blue square.
//   scans.pdf    A page of 200 points. Above a JPEG 2000 picture, left red and right blue, below a
//                fax picture, left black and right white.
// Their fonts, Lato and Noto Sans JP, may be put into documents (SIL Open Font License).
import { readFileSync } from "node:fs";

export const made = (name: "letters.pdf" | "scans.pdf") =>
  readFileSync(new URL(name, import.meta.url));

/** The objects of a PDF from number 1, of which the first is the catalog. */
function written(objects: string[], trailer = "") {
  let text = "%PDF-1.7\n";
  const starts = objects.map((object, index) => {
    const start = text.length;
    text += `${String(index + 1)} 0 obj\n${object}\nendobj\n`;
    return `${String(start).padStart(10, "0")} 00000 n \n`;
  });
  const size = String(objects.length + 1);
  const table = `xref\n0 ${size}\n0000000000 65535 f \n${starts.join("")}`;
  const end = `trailer\n<< /Size ${size} /Root 1 0 R ${trailer} >>\nstartxref\n${String(text.length)}\n%%EOF\n`;
  return Buffer.from(text + table + end, "latin1");
}

type Page = { text: string; size?: [number, number]; more?: string };
/** A PDF of these pages. `catalog` is added to the whole, `more` to a page. */
export function pdf(pages: Page[], catalog = "", objects: string[] = [], trailer = "") {
  // 1 the catalog, 2 the list of pages, 3 the font, then two for each page, then the others.
  const list = pages.map((_, index) => `${String(4 + 2 * index)} 0 R`).join(" ");
  return written(
    [
      `<< /Type /Catalog /Pages 2 0 R ${catalog} >>`,
      `<< /Type /Pages /Count ${String(pages.length)} /Kids [${list}] >>`,
      "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
      ...pages.flatMap(({ text, size: [width, height] = [595, 842], more = "" }, index) => {
        const drawing = `BT /F1 40 Tf 40 ${String(height - 80)} Td (${text}) Tj ET`;
        return [
          `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${String(width)} ${String(height)}] ` +
            `/Resources << /Font << /F1 3 0 R >> >> /Contents ${String(5 + 2 * index)} 0 R ${more} >>`,
          `<< /Length ${String(drawing.length)} >>\nstream\n${drawing}\nendstream`,
        ];
      }),
      ...objects,
    ],
    trailer,
  );
}

const link = (top: number, does: string) =>
  `<< /Type /Annot /Subtype /Link /Rect [40 ${String(top - 40)} 340 ${String(top)}] ${does} >>`;
const script = (name: string) =>
  `<< /S /JavaScript /JS (globalThis.ran = "${name}"; app.alert\\("${name}"\\);) >>`;

/** It tries to run something in every way that a PDF knows, and has links that lead out and inside. */
export const busy = pdf(
  [
    {
      text: "First",
      more:
        `/AA << /O ${script("page")} >> /Annots [` +
        link(700, "/A << /S /URI /URI (https://elsewhere.example/offer) >>") +
        link(640, "/A << /S /URI /URI (javascript:globalThis.ran='link') >>") +
        link(580, `/A ${script("action")}`) +
        link(520, "/A << /S /Launch /F (calc.exe) >>") +
        link(460, "/Dest [8 0 R /Fit]") +
        link(400, "/A << /S /URI /URI (ftp://elsewhere.example/offer) >>") +
        "<< /Type /Annot /Subtype /Widget /FT /Tx /T (name) /V (typed) /Rect [40 340 340 380] " +
        `/AA << /K ${script("field")} >> >>` +
        "<< /Type /Annot /Subtype /Widget /FT /Btn /Ff 65536 /T (send) /Rect [40 280 340 320] " +
        "/A << /S /SubmitForm /F << /FS /URL /F (https://elsewhere.example/form) >> >> >>" +
        "]",
    },
    { text: "Second" },
    { text: "Third" },
  ],
  `/OpenAction ${script("open")} /Names << /JavaScript << /Names [(a) ${script("names")}] >> >>`,
);

export const long = pdf(
  Array.from({ length: 500 }, (_, index) => ({
    text: `Page ${String(index + 1)}`,
    // Some lie on their side.
    ...(index % 7 === 3 && { size: [842, 595] as [number, number] }),
  })),
);

/** Its password is not empty, so nobody reads it without one. */
export const locked = pdf(
  [{ text: "Secret" }],
  "",
  [
    `<< /Filter /Standard /V 1 /R 2 /Length 40 /P -4 /O <${"5a".repeat(32)}> /U <${"a5".repeat(32)}> >>`,
  ],
  `/Encrypt 6 0 R /ID [<${"01".repeat(16)}> <${"01".repeat(16)}>]`,
);
export const broken = Buffer.concat([made("letters.pdf").subarray(0, 900), Buffer.alloc(2000, 7)]);
