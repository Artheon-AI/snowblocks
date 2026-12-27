// PROTOTYPE ONLY. A look into a file, wherever one stands: on the Files tab, in an email.
import { Download, FileImage, FileSpreadsheet, FileText, X } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { toast } from "sonner";

import { cn } from "@/lib/utils";

import { Button } from "../../../ui/button";
import { Dialog, DialogContent, DialogTitle } from "../../../ui/dialog";
import { RichText } from "../rich-editor";
import { PAPERS } from "../seed/stories";

export const sizeOf = (bytes: number): string =>
  bytes > 1e6
    ? `${(bytes / 1e6).toFixed(1)} MB`
    : `${String(Math.max(1, Math.round(bytes / 1e3)))} KB`;

export type Look = { name: string; size: string; url?: string | undefined; note?: string };

const isImage = (name: string) => /\.(png|jpe?g|gif|webp|svg|avif)$/i.test(name);
export function FileSign({ name, className }: { name: string; className?: string }) {
  const Icon = isImage(name)
    ? FileImage
    : /\.(xlsx?|csv)$/i.test(name)
      ? FileSpreadsheet
      : FileText;
  return <Icon className={cn("size-4 shrink-0 text-icon", className)} aria-hidden />;
}

function Words({ url }: { url: string }) {
  const [text, setText] = useState("");
  useEffect(() => {
    void fetch(url)
      .then((answer) => answer.text())
      .then((found) => setText(found.slice(0, 20_000)));
  }, [url]);
  return <pre className="font-mono text-xs whitespace-pre-wrap">{text}</pre>;
}

function Inside({ file }: { file: Look }): ReactNode {
  const { name, url } = file;
  if (url && isImage(name)) return <img src={url} alt={name} className="m-auto max-w-full" />;
  if (url && /\.pdf$/i.test(name))
    return <iframe src={url} title={name} className="h-[70vh] w-full" />;
  if (url && /\.(txt|md|csv|json)$/i.test(name))
    return (
      <Sheet>
        <Words url={url} />
      </Sheet>
    );
  const paper = PAPERS[name];
  if (Array.isArray(paper))
    return (
      <Sheet>
        <table className="w-full border-collapse text-xs tabular-nums">
          <tbody>
            {paper.map((row, index) => (
              <tr key={row.join()}>
                {row.map((cell, at) => (
                  <td
                    key={`${cell}-${String(at)}`}
                    className={cn("border border-hair px-2 py-1.5", index === 0 && "font-medium")}
                  >
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </Sheet>
    );
  if (paper)
    return (
      <Sheet>
        <RichText body={paper} />
      </Sheet>
    );
  return (
    <p className="m-auto flex flex-col items-center gap-3 text-text-2">
      <FileSign name={name} className="size-6" />
      There is no preview for this kind of file.
    </p>
  );
}
const Sheet = ({ children }: { children: ReactNode }) => (
  <div className="mx-auto min-h-full w-full max-w-xl surface-card rounded-sm px-[8%] py-10">
    {children}
  </div>
);

export function FileLook({ file, close }: { file: Look; close: () => void }) {
  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <DialogContent
        showCloseButton={false}
        className="flex h-[min(44rem,calc(100dvh-2rem))] max-w-[calc(100%-1rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-3xl"
      >
        <div className="flex h-(--head-h) shrink-0 items-center gap-2 border-b border-hair pr-2 pl-(--space-4)">
          <FileSign name={file.name} />
          <DialogTitle className="min-w-0 truncate">{file.name}</DialogTitle>
          <span className="shrink-0 text-text-3">{file.size}</span>
          <span className="ml-auto flex shrink-0 items-center gap-1">
            {file.url ? (
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Download"
                title="Download"
                nativeButton={false}
                render={<a href={file.url} download={file.name} />}
              >
                <Download />
              </Button>
            ) : (
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Download"
                title="Download"
                onClick={() => toast("This file is only drawn in the prototype", { id: "file" })}
              >
                <Download />
              </Button>
            )}
            <Button variant="ghost" size="icon-sm" aria-label="Close" onClick={close}>
              <X />
            </Button>
          </span>
        </div>
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto bg-well/40 p-(--space-4)">
          <Inside file={file} />
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** The files of an email or a note, each a press away from a look. */
export function FileChips({ files }: { files: Look[] }) {
  const [open, setOpen] = useState<Look | null>(null);
  if (files.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-1.5">
      {files.map((file) => (
        <button
          key={file.name}
          type="button"
          onClick={() => setOpen(file)}
          className="flex h-(--ctl-sm) max-w-full min-w-0 items-center gap-1.5 rounded-md border border-hair-2 bg-card px-2 outline-none hover:bg-(--card-hover) focus-visible:ring-2 focus-visible:ring-ring"
        >
          <FileSign name={file.name} className="size-3.5" />
          <span className="truncate">{file.name}</span>
          <span className="shrink-0 text-xs text-text-3">{file.size}</span>
        </button>
      ))}
      {open && <FileLook file={open} close={() => setOpen(null)} />}
    </div>
  );
}
