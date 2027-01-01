import { Upload as UploadSign, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";

import { Button } from "@/components/ui/button";
import { RecordLines } from "@/features/records/record-lines";
import { personIn, useSource } from "@/features/records/source";
import { whoIs } from "@/features/records/who";
import { agoIn, wholeMoment } from "@/lib/moments";
import { useFileDrop } from "@/lib/drops";
import { useHeldFocus } from "@/lib/focus";
import { useClock } from "@/lib/today";
import { calledBy } from "@/sync/records/columns";
import { useOf, useSeen } from "@/sync/records/use-records";
import { sizeOf, type FileRecord } from "./file";
import { FileLook } from "./file-look";
import { FileName } from "./file-name";
import { FileSign } from "./file-sign";
import { useFilesOf } from "./files-of";
import "./files.css";
import { OnItsWay } from "./on-its-way";

/**
 * The files about a record, the newest first, each to look at, to download and to remove. Files
 * can be dropped anywhere on the tab.
 */
export function FilesOfRecord({ id }: { id: string }) {
  const source = useSource();
  const { records, canEdit } = source;
  const { uploads } = records;
  const { list, ids, count, failed, gone } = useFilesOf(id);
  const all = useSyncExternalStore(uploads.watch, () => uploads.of(id));
  useEffect(() => uploads.show(id), [uploads, id]);
  useEffect(() => uploads.arrived([...ids, ...gone]), [uploads, ids, gone, all]);
  // One that arrived is in both for a moment.
  const own = all.filter(({ id }) => !ids.includes(id) && !gone.has(id)).toReversed();
  const [looked, look] = useState<string>();
  const input = useRef<HTMLInputElement>(null);
  const head = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLElement>(null);
  const kind = useOf(records, id, () => records.get(id)?.kind);
  const isKnown = count !== undefined;
  const says = () => {
    if (!isKnown) return "Loading files…";
    if (!count) return "No files yet";
    return `${count.toLocaleString("en")} ${count === 1 ? "file" : "files"}`;
  };
  const goOn = () => head.current?.focus();
  const box = useRef<HTMLDivElement>(null);
  const onFocus = useHeldFocus(head);
  const on = useMemo(() => (canEdit && kind ? { kind, id } : undefined), [canEdit, kind, id]);
  useFileDrop(box, id, on && (({ files, folders }) => uploads.start("file", files, on, folders)));
  const choose = () => input.current?.click();
  /** The keyboard goes on to the file that takes the place of this one. */
  const remove = (file: string) => {
    const at = ids.indexOf(file);
    const next = [ids[at + 1], ids[at - 1]]
      .map((one) => one && box.current?.querySelector<HTMLElement>(`[data-file="${one}"]`))
      .find(Boolean);
    if (next) next.focus({ preventScroll: true });
    else goOn();
    records.delete({ kind: "file", id: file });
  };
  return (
    <div ref={box} onFocus={onFocus} className="@container flex flex-col">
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
          {on && (
            <>
              <Button variant="outline" size="sm" className="max-sm:h-11" onClick={choose}>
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
                  uploads.start("file", [...(target.files ?? [])], on);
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
              remove={canEdit ? () => remove(file) : undefined}
              look={(from) => {
                opener.current = from;
                look(file);
              }}
            />
          )}
        />
      )}
      {on && count === 0 && !own.length && (
        <button
          type="button"
          onClick={choose}
          className="file-empty grid min-h-32 place-items-center rounded-lg border border-dashed border-hair-2 text-text-2 hover:bg-(--wash)"
        >
          Drop a file here, or choose one
        </button>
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

function FileLine({
  id,
  look,
  remove,
}: {
  id: string;
  look: (from: HTMLElement) => void;
  /** Missing for whoever can only read. */
  remove: (() => void) | undefined;
}) {
  const source = useSource();
  const file = useSeen(source.records, id) as FileRecord | undefined;
  const ago = useClock(() => (file ? agoIn(file.created_at, source.zone) : ""));
  if (!file) return null;
  const { created_at, added_by, added_with } = file;
  const name = calledBy(file);
  const person = added_by ? personIn(source, added_by)?.person : undefined;
  const who = whoIs(source.people, { person, agent: added_with } as Parameters<typeof whoIs>[1]);
  return (
    <div className="file-row flex size-full items-center gap-1 hover:bg-(--wash-hover)">
      <button
        type="button"
        data-file={id}
        title={name}
        onClick={({ currentTarget }) => look(currentTarget)}
        className="flex min-w-0 flex-1 items-center gap-(--space-2-5) self-stretch text-left -outline-offset-2"
      >
        <FileSign name={name} />
        <span className="flex min-w-0 flex-1 flex-col">
          <FileName name={name} className="font-medium" />
          <span className="truncate text-text-3" title={wholeMoment(created_at, source.zone)}>
            {who}, {ago}
          </span>
        </span>
      </button>
      {remove && (
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label={`Remove ${name}`}
          title="Remove"
          className="file-remove text-icon"
          onClick={remove}
        >
          <X aria-hidden />
        </Button>
      )}
      <span className="w-16 shrink-0 text-right text-text-3 tabular-nums @max-xs:hidden">
        {sizeOf(file.size)}
      </span>
    </div>
  );
}
