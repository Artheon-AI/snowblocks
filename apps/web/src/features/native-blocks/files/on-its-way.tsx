import { X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useSource } from "@/features/records/source";
import type { Upload } from "@/sync/records/uploads";
import { useOf } from "@/sync/records/use-records";
import { sizeOf } from "./file";
import { FileName } from "./file-name";
import { FileSign } from "./file-sign";
import { canTryAgain, whereIs, whyNot } from "./why";

/** One that somebody chose on this page and that no list has yet, or that did not get there. */
export function OnItsWay({ upload, leave }: { upload: Upload; leave: () => void }) {
  const { records, canEdit } = useSource();
  const { uploads } = records;
  const { id, name, state, isStopped } = upload;
  const isFailed = state === "failed";
  const where = useOf(records, upload.about.id, () => whereIs(records, upload.about.id));
  const act = (does: () => void) => () => {
    leave();
    does();
  };
  const closes = isFailed
    ? { says: "Dismiss", does: () => uploads.drop(id) }
    : { says: "Stop", does: () => uploads.stop(id) };
  return (
    <div className="file-on-its-way flex items-center gap-(--space-2-5) py-1">
      <span
        className={`flex min-w-0 flex-1 items-center gap-(--space-2-5) ${isFailed ? "" : "file-faded"}`}
      >
        <FileSign name={name} />
        <span className="flex min-w-0 flex-1 flex-col">
          <span title={name} className="flex min-w-0">
            <FileName name={name} className="font-medium" />
          </span>
          {isFailed ? (
            <span role="alert" className="text-pretty text-destructive">
              {whyNot(upload, where)}
            </span>
          ) : (
            <Progress upload={upload} />
          )}
        </span>
      </span>
      {isFailed && canEdit && canTryAgain(upload) && (
        <Button
          variant="outline"
          size="sm"
          className="max-sm:h-11"
          onClick={act(() => uploads.again(id))}
        >
          Try again
        </Button>
      )}
      {!isStopped && (
        <Button
          variant="ghost"
          size={isFailed ? "icon-sm" : "icon-xs"}
          aria-label={`${closes.says} ${name}`}
          title={closes.says}
          onClick={act(closes.does)}
        >
          <X aria-hidden />
        </Button>
      )}
      {!isFailed && (
        <span className="file-faded w-16 shrink-0 text-right text-text-3 tabular-nums @max-xs:hidden">
          {sizeOf(upload.size)}
        </span>
      )}
    </div>
  );
}

/** How far it is, as a thin line. Words only where a line would say nothing. */
function Progress({ upload: { name, size, state, sent, isStopped } }: { upload: Upload }) {
  const says = isStopped
    ? "Stopping…"
    : state === "waiting"
      ? "Waiting…"
      : state === "unknown"
        ? "Not known to be saved yet"
        : undefined;
  if (says) return <span className="truncate text-text-3">{says}</span>;
  // All of it is there before its record is.
  const part = state === "sending" ? Math.floor((sent / (size || 1)) * 100) : 100;
  return (
    <span
      role="progressbar"
      aria-label={`Uploading ${name}`}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={part}
      className="file-bar"
    >
      <span style={{ width: `${String(part)}%` }} />
    </span>
  );
}
