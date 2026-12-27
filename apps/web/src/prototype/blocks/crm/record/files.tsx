// PROTOTYPE ONLY. The files of a record. A file is added by choosing it or dropping it here.
import { FileText, Upload, X } from "lucide-react";
import { useRef, useState } from "react";

import { cn } from "@/lib/utils";

import { Button } from "../../../ui/button";
import { told } from "../actions";
import { agoLabel } from "../dates";
import { around } from "../derive";
import { whoName } from "../marks";
import { addFile, deleteFile, type Data, type Rec } from "../model";

const size = (bytes: number) =>
  bytes > 1e6
    ? `${(bytes / 1e6).toFixed(1)} MB`
    : `${String(Math.max(1, Math.round(bytes / 1e3)))} KB`;

export function Files({ data, rec }: { data: Data; rec: Rec }) {
  const { files } = around(data, rec.ref);
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const add = (list: FileList | null) => {
    for (const file of list ?? [])
      addFile({ name: file.name, size: size(file.size), about: [rec.ref] });
  };
  return (
    <div
      onDragOver={(event) => {
        event.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => {
        event.preventDefault();
        setOver(false);
        add(event.dataTransfer.files);
      }}
      className={cn(
        "flex min-h-40 flex-col rounded-lg",
        over && "outline-2 outline-offset-4 outline-hair-3 outline-dashed",
      )}
    >
      <div className="flex items-center justify-between pb-(--space-2)">
        <span className="text-text-2">
          {files.length === 0
            ? "Drop a file here"
            : `${String(files.length)} ${files.length === 1 ? "file" : "files"}`}
        </span>
        <Button variant="outline" size="sm" onClick={() => input.current?.click()}>
          <Upload data-icon="inline-start" />
          Add a file
        </Button>
        <input
          ref={input}
          type="file"
          multiple
          hidden
          onChange={(event) => add(event.target.files)}
        />
      </div>
      <ul className="border-t border-hair">
        {files.map((file) => (
          <li
            key={file.id}
            className="group/file flex min-h-(--line-h) items-center gap-(--space-2-5) border-b border-hair"
          >
            <FileText className="size-4 shrink-0 text-icon" aria-hidden />
            <span className="min-w-0 flex-1 truncate">{file.name}</span>
            <button
              type="button"
              aria-label={`Remove ${file.name}`}
              onClick={() => told(`${file.name} is removed`, deleteFile(file.id))}
              className="grid size-6 place-items-center rounded-md text-icon opacity-0 outline-none group-hover/file:opacity-100 hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring"
            >
              <X className="size-3.5" />
            </button>
            <span className="shrink-0 text-text-2 tabular-nums">{file.size}</span>
            <span className="w-44 shrink-0 truncate text-right text-text-3 @max-xl:hidden">
              {whoName(file.by)}, {agoLabel(file.at).toLowerCase()}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
