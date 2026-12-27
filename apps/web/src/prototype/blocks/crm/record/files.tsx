// PROTOTYPE ONLY. The files of a record: those added here, and those that came with its mail. Any of
// them opens for a look, and a new one is dropped anywhere on the list.
import { Mail, Upload, X } from "lucide-react";
import { useRef, useState } from "react";

import { cn } from "@/lib/utils";

import { Button } from "../../../ui/button";
import { told } from "../actions";
import { agoLabel, fullDate } from "../dates";
import { around } from "../derive";
import { whoName } from "../marks";
import { addFile, deleteFile, type Data, type Rec } from "../model";
import { FileLook, FileSign, sizeOf, type Look } from "./file-look";
import { canRead, partyOf } from "./who";

type Line = Look & {
  id: string;
  at: string;
  from: string;
  /** The conversation it came with. */
  thread?: string;
  subject?: string;
};

export function filesOf(data: Data, rec: Rec): Line[] {
  const near = around(data, rec.ref);
  return [
    ...near.files.map((file) => ({
      id: file.id,
      name: file.name,
      size: file.size,
      url: file.url,
      at: file.at,
      from: whoName(file.by),
    })),
    ...near.emails.filter(canRead).flatMap((mail) =>
      (mail.files ?? []).map((file) => ({
        ...file,
        id: `${mail.id}/${file.name}`,
        at: mail.at,
        from: partyOf(data, mail.from).name,
        thread: mail.thread,
        subject: mail.subject,
      })),
    ),
  ].sort((a, b) => b.at.localeCompare(a.at));
}

export function Files({
  data,
  rec,
  title,
  onThread,
}: {
  data: Data;
  rec: Rec;
  /** In a column of its own it has a heading. */
  title?: string;
  onThread: (thread: string) => void;
}) {
  const files = filesOf(data, rec);
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [open, setOpen] = useState<Line | null>(null);
  const add = (list: FileList | null) => {
    for (const file of list ?? [])
      addFile({
        name: file.name,
        size: sizeOf(file.size),
        about: [rec.ref],
        url: URL.createObjectURL(file),
      });
  };
  return (
    <div
      onDragOver={(event) => {
        event.preventDefault();
        setOver(true);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false);
      }}
      onDrop={(event) => {
        event.preventDefault();
        setOver(false);
        add(event.dataTransfer.files);
      }}
      className={cn(
        "@container flex flex-col rounded-lg",
        !title && "min-h-40",
        over && "bg-(--wash) outline-2 outline-offset-4 outline-ring outline-dashed",
      )}
    >
      <div className="flex min-h-(--ctl-sm) items-center justify-between pb-(--space-2)">
        {title ? (
          <h3 className="font-semibold">{title}</h3>
        ) : (
          <span className="text-text-2">
            {files.length === 0
              ? "No files yet"
              : `${String(files.length)} ${files.length === 1 ? "file" : "files"}`}
          </span>
        )}
        <Button
          data-changes
          variant={title ? "ghost" : "outline"}
          size={title ? "icon-xs" : "sm"}
          aria-label="Add a file"
          title={title && "Add a file"}
          onClick={() => input.current?.click()}
        >
          <Upload data-icon="inline-start" />
          {!title && "Add a file"}
        </Button>
        <input
          ref={input}
          type="file"
          multiple
          hidden
          onChange={(event) => {
            add(event.target.files);
            event.target.value = "";
          }}
        />
      </div>
      {files.length === 0 ? (
        title ? (
          <p className="text-text-3">Drop a file here</p>
        ) : (
          <button
            type="button"
            onClick={() => input.current?.click()}
            className="grid min-h-32 place-items-center rounded-lg border border-dashed border-hair-2 text-text-2 outline-none hover:bg-(--wash) focus-visible:ring-2 focus-visible:ring-ring"
          >
            Drop a file here, or choose one
          </button>
        )
      ) : (
        <ul className="border-t border-hair">
          {files.map((file) => {
            const { thread } = file;
            return (
              <li
                key={file.id}
                className="group/file flex min-h-(--item-h) items-center gap-1 border-b border-hair hover:bg-(--wash-hover)"
              >
                <button
                  type="button"
                  onClick={() => setOpen(file)}
                  title={file.name}
                  className="flex min-w-0 flex-1 items-center gap-(--space-2-5) self-stretch py-1 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                >
                  <FileSign name={file.name} />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate font-medium">{file.name}</span>
                    <span className="truncate text-text-3" title={fullDate(file.at)}>
                      {file.from}, {agoLabel(file.at).toLowerCase()}
                    </span>
                  </span>
                </button>
                {thread ? (
                  <button
                    type="button"
                    onClick={() => onThread(thread)}
                    title={`Came with “${file.subject ?? ""}”`}
                    className="flex h-(--ctl-xs) max-w-[45%] shrink-0 items-center gap-1.5 rounded-md px-1.5 text-text-2 outline-none hover:bg-(--wash-on) hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <Mail className="size-3.5 shrink-0 text-icon" aria-hidden />
                    <span className="truncate @max-lg:sr-only">{file.subject}</span>
                  </button>
                ) : (
                  <button
                    data-changes
                    type="button"
                    aria-label={`Remove ${file.name}`}
                    title="Remove"
                    onClick={() => told(`${file.name} is removed`, deleteFile(file.id))}
                    className="grid size-(--ctl-xs) place-items-center rounded-md text-icon opacity-0 outline-none group-hover/file:opacity-100 hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:opacity-70"
                  >
                    <X className="size-3.5" />
                  </button>
                )}
                <span className="w-16 shrink-0 text-right text-text-3 tabular-nums @max-xs:hidden">
                  {file.size}
                </span>
              </li>
            );
          })}
        </ul>
      )}
      {open && <FileLook file={open} close={() => setOpen(null)} />}
    </div>
  );
}
