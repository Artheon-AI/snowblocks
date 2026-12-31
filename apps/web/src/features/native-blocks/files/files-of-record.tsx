import { Upload as UploadSign, X } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";

import { Button } from "@/components/ui/button";
import { RecordLines } from "@/features/records/record-lines";
import { personIn, useSource } from "@/features/records/source";
import { whoIs } from "@/features/records/who";
import { agoOf, fullDate } from "@/lib/dates";
import { useClock } from "@/lib/today";
import type { Upload } from "@/sync/records/uploads";
import { useSeen } from "@/sync/records/use-records";
import { sizeOf, type FileRecord } from "./file";
import { FileLook } from "./file-look";
import { FileSign } from "./file-sign";
import { useFilesOf } from "./files-of";
import "./files.css";
import { canTryAgain, whyNot } from "./why";

const size = "w-16 shrink-0 text-right text-text-3 tabular-nums @max-xs:hidden";

/** The files about a record, the newest first, each to look at and to download. */
export function FilesOfRecord({ id }: { id: string }) {
  const source = useSource();
  const { records, canEdit } = source;
  const { uploads } = records;
  const { list, ids, count, failed } = useFilesOf(id);
  const all = useSyncExternalStore(uploads.watch, () => uploads.of(id));
  useEffect(() => uploads.show(id), [uploads, id]);
  useEffect(() => uploads.arrived(ids), [uploads, ids, all]);
  // One that arrived is in both for a moment.
  const own = all.filter(({ id }) => !ids.includes(id)).toReversed();
  const [looked, look] = useState<string>();
  const input = useRef<HTMLInputElement>(null);
  const head = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLElement>(null);
  const kind = records.get(id)?.kind;
  const isKnown = count !== undefined;
  const says = () => {
    if (!isKnown) return "Loading files…";
    if (!count) return "No files yet";
    return `${count.toLocaleString("en")} ${count === 1 ? "file" : "files"}`;
  };
  const goOn = () => head.current?.focus();
  return (
    <div className="@container flex flex-col">
      <div
        ref={head}
        tabIndex={-1}
        className="flex min-h-[calc(var(--ctl-sm)+var(--space-2))] items-center justify-between gap-2 pb-(--space-2) outline-none"
      >
        {failed && !isKnown ? (
          <p role="alert">Could not load the files</p>
        ) : (
          <p role="status" className="text-text-2 tabular-nums">
            {says()}
          </p>
        )}
        <div className="flex gap-2">
          {failed && !isKnown && (
            <Button variant="outline" size="sm" className="max-sm:h-11" onClick={list.retry}>
              Retry
            </Button>
          )}
          {canEdit && kind && (
            <>
              <Button
                variant="outline"
                size="sm"
                className="max-sm:h-11"
                onClick={() => input.current?.click()}
              >
                <UploadSign aria-hidden />
                Add a file
              </Button>
              <input
                ref={input}
                type="file"
                multiple
                hidden
                aria-label="Files to add"
                onChange={({ target }) => {
                  uploads.start("file", [...(target.files ?? [])], { kind, id });
                  // The same one can be chosen again.
                  target.value = "";
                }}
              />
            </>
          )}
        </div>
      </div>
      {own.length > 0 && (
        <ul aria-label="Files on their way">
          {own.map((one) => (
            <li key={one.id} className="border-t border-hair">
              <OnItsWay upload={one} leave={goOn} />
            </li>
          ))}
        </ul>
      )}
      {!!count && (
        <RecordLines
          label="Files"
          {...{ list, ids }}
          length={count}
          height="file-line"
          line={(file) => (
            <FileLine
              id={file}
              look={(from) => {
                opener.current = from;
                look(file);
              }}
            />
          )}
        />
      )}
      {looked && (
        <FileLook
          key={looked}
          id={looked}
          closed={() => look(undefined)}
          finalFocus={() => (opener.current?.isConnected ? opener.current : head.current)}
        />
      )}
    </div>
  );
}

function FileLine({ id, look }: { id: string; look: (from: HTMLElement) => void }) {
  const source = useSource();
  const file = useSeen(source.records, id) as FileRecord | undefined;
  const ago = useClock(() => (file ? agoOf(file.created_at).toLowerCase() : ""));
  if (!file) return null;
  const { name, created_at, added_by, added_with } = file;
  const person = added_by ? personIn(source, added_by)?.person : undefined;
  const who = whoIs(source.people, { person, agent: added_with } as Parameters<typeof whoIs>[1]);
  return (
    <button
      type="button"
      title={name}
      onClick={({ currentTarget }) => look(currentTarget)}
      className="flex size-full items-center gap-(--space-2-5) text-left -outline-offset-2 hover:bg-(--wash-hover)"
    >
      <FileSign name={name} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate font-medium">{name}</span>
        <span className="truncate text-text-3" title={fullDate(created_at)}>
          {who}, {ago}
        </span>
      </span>
      <span className={size}>{sizeOf(file.size)}</span>
    </button>
  );
}

/** One that somebody chose on this page and that no list has yet, or that did not get there. */
function OnItsWay({ upload, leave }: { upload: Upload; leave: () => void }) {
  const { records, canEdit } = useSource();
  const { id, name, state, sent } = upload;
  const isFailed = state === "failed";
  const says = () => {
    if (isFailed) return whyNot(upload);
    if (state === "waiting") return "Waiting…";
    if (state === "unknown") return "Not known to be saved yet";
    const part = Math.floor((sent / upload.size) * 100);
    return state === "sending" && part > 0 && part < 100
      ? `Uploading… ${String(part)}%`
      : "Uploading…";
  };
  const act = (does: () => void) => () => {
    leave();
    does();
  };
  return (
    <div className="file-on-its-way flex items-center gap-(--space-2-5) py-1">
      <FileSign name={name} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span title={name} className={`truncate font-medium ${isFailed ? "" : "text-text-2"}`}>
          {name}
        </span>
        <span
          role={isFailed ? "alert" : undefined}
          className={isFailed ? "text-pretty text-destructive" : "truncate text-text-3"}
        >
          {says()}
        </span>
      </span>
      {isFailed ? (
        <>
          {canEdit && canTryAgain(upload) && (
            <Button
              variant="outline"
              size="sm"
              className="max-sm:h-11"
              onClick={act(() => records.uploads.again(id))}
            >
              Try again
            </Button>
          )}
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={`Dismiss ${name}`}
            title="Dismiss"
            onClick={act(() => records.uploads.drop(id))}
          >
            <X aria-hidden />
          </Button>
        </>
      ) : (
        <span className={size}>{sizeOf(upload.size)}</span>
      )}
    </div>
  );
}
