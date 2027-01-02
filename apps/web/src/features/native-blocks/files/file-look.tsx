import { Dialog } from "@base-ui/react/dialog";
import { Download } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Close, Scrim } from "@/components/window";
import { useNotice } from "@/features/records/messages";
import { useSource } from "@/features/records/source";
import { calledBy } from "@/sync/records/columns";
import { useSeen } from "@/sync/records/use-records";
import type { TransferProblem } from "@/sync/transfers/types";
import { sizeOf, type FileRecord } from "./file";
import { FileName } from "./file-name";
import "./files.css";
import { FileSign } from "./file-sign";
import { NoPreview } from "./no-preview";
import { Pdf } from "./pdf";
import { TextSheet } from "./text-sheet";
import { whyOf } from "./why";
import { isText, wordsOf, type Words } from "./words-of";

const PDF = "application/pdf";
/** As pictures only. In a picture an SVG runs no script and loads nothing. */
const pictures = [
  ...["image/png", "image/jpeg", "image/gif", "image/webp", "image/avif", "image/svg+xml"],
];
/** The content of a file, as far as this window has it. */
type Content = { blob: Blob } & (
  | { bytes: Uint8Array }
  | { picture: string }
  /** Nothing if it only says that it is a text. */
  | { words: Words | undefined }
);

/** A look at a file. What is in it is only here, and goes with the window. */
export function FileLook({
  id,
  closed,
  finalFocus,
}: {
  id: string;
  closed: () => void;
  finalFocus: () => HTMLElement | null;
}) {
  const { records } = useSource();
  const now = useSeen(records, id) as FileRecord | undefined;
  /** What it was called stays, also once somebody removed it. */
  const [last, setLast] = useState(now);
  if (now && now !== last) setLast(now);
  const isGone = !now || !!now.trashed_at;
  const [isOpen, setOpen] = useState(true);
  const download = useRef<HTMLButtonElement>(null);
  const type = now?.media_type ?? "";
  const hasWords = isText(type, last?.name ?? "");
  const isShown = type === PDF || pictures.includes(type) || hasWords;
  const [times, setTimes] = useState(0);
  const { content, problem } = useContent(isShown && !isGone ? id : undefined, type, times);
  const saving = useSaving(content?.blob);
  if (!last) return null;
  const { size } = last;
  const name = calledBy(last);

  const inside = (): ReactNode => {
    const why = isGone ? whyOf.gone : problem && whyOf[problem];
    if (why)
      return (
        <div className="m-auto flex flex-col items-center gap-3 p-(--space-4) text-center">
          <p role="alert" className="text-pretty">
            {why}
          </p>
          {!isGone && (
            <Button
              variant="outline"
              className="max-sm:h-11"
              onClick={() => {
                // The button goes away.
                download.current?.focus();
                setTimes(times + 1);
              }}
            >
              Retry
            </Button>
          )}
        </div>
      );
    if (!isShown) return <NoPreview />;
    if (!content)
      return (
        <p role="status" className="m-auto text-text-2">
          Loading…
        </p>
      );
    if ("bytes" in content) return <Pdf bytes={content.bytes} name={name} />;
    if ("words" in content)
      return (
        <TextSheet
          {...{ words: content.words, name, isSaving: saving.isSaving }}
          save={() => void saving.save({ id, name })}
        />
      );
    return <Picture address={content.picture} name={name} />;
  };
  return (
    <Dialog.Root
      open={isOpen}
      onOpenChange={setOpen}
      onOpenChangeComplete={(open) => !open && closed()}
    >
      <Dialog.Portal>
        <Scrim />
        <Dialog.Popup
          initialFocus={download}
          finalFocus={finalFocus}
          className="file-look centred-window window-middle surface-pop flex flex-col overflow-hidden rounded-2xl outline-none"
        >
          <div className="flex h-(--head-h) shrink-0 items-center gap-2 border-b border-hair pr-2 pl-(--space-4)">
            <FileSign name={name} />
            <Dialog.Title title={name} className="type-title min-w-0 text-base">
              <FileName name={name} />
            </Dialog.Title>
            <span className="shrink-0 text-text-3 tabular-nums">{sizeOf(size)}</span>
            <span className="ml-auto flex shrink-0 items-center gap-1">
              <Button
                ref={download}
                variant="ghost"
                size="icon-sm"
                aria-label="Download"
                title="Download"
                className="text-icon"
                focusableWhenDisabled
                disabled={isGone || saving.isSaving}
                onClick={() => void saving.save({ id, name })}
              >
                <Download aria-hidden />
              </Button>
              <Close label="Close" />
            </span>
          </div>
          {saving.problem && (
            <p role="alert" className="border-b border-hair px-(--space-4) py-2 text-destructive">
              {name} was not downloaded. {whyOf[saving.problem]}
            </p>
          )}
          <div className="flex min-h-0 flex-1 flex-col">{inside()}</div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function Picture({ address, name }: { address: string; name: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <NoPreview />;
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto p-(--space-4)">
      <img
        src={address}
        alt={name}
        className="m-auto max-w-full shrink-0"
        onError={() => setFailed(true)}
      />
    </div>
  );
}

type Found = { content?: Content; problem?: TransferProblem };
/** Fetches what this window draws. It stops when the window closes, and lets go of what it has. */
function useContent(id: string | undefined, type: string, times: number) {
  const { transfers } = useSource().records;
  const key = `${id ?? ""} ${type} ${String(times)}`;
  const [found, setFound] = useState<{
    key: string;
    content?: Content;
    problem?: TransferProblem;
  }>();
  useEffect(() => {
    if (!id) return;
    const stopping = new AbortController();
    async function fetch(file: string): Promise<Found> {
      const answer = await transfers.fetch(file, stopping.signal);
      if ("problem" in answer) return { problem: answer.problem };
      const { content: blob } = answer;
      if (type === PDF)
        return { content: { blob, bytes: new Uint8Array(await blob.arrayBuffer()) } };
      if (!pictures.includes(type))
        return { content: { blob, words: wordsOf(new Uint8Array(await blob.arrayBuffer())) } };
      return { content: { blob, picture: await drawable(blob, type) } };
    }
    fetch(id).then(
      (now) => !stopping.signal.aborted && setFound({ key, ...now }),
      () => !stopping.signal.aborted && setFound({ key, problem: "lost" }),
    );
    return () => stopping.abort();
  }, [transfers, id, type, key]);
  const now: Found = found?.key === key ? found : {};
  return now;
}
/** The picture itself instead of an address of it, so no browser can open it as a page. */
const drawable = (content: Blob, type: string) =>
  new Promise<string>((done, failed) => {
    const reader = new FileReader();
    reader.onload = () => done(reader.result as string);
    reader.onerror = () => failed(reader.error ?? new Error("unreadable"));
    reader.readAsDataURL(new Blob([content], { type }));
  });

/** Saves a file under its name. It goes on when the window closes. */
function useSaving(known: Blob | undefined) {
  const { transfers } = useSource().records;
  const { tell } = useNotice();
  const [isSaving, setSaving] = useState(false);
  const [problem, setProblem] = useState<TransferProblem>();
  const isHere = useRef(true);
  useEffect(() => {
    isHere.current = true;
    return () => {
      isHere.current = false;
    };
  }, []);
  async function save(file: { id: string; name: string }) {
    setSaving(true);
    setProblem(undefined);
    const answer = await transfers.save(file, known);
    setSaving(false);
    if ("problem" in answer) {
      if (isHere.current) return setProblem(answer.problem);
      return tell("download", {
        said: `${file.name} was not downloaded`,
        why: whyOf[answer.problem],
      });
    }
    const { savedAs } = answer;
    // A browser says so by itself.
    if (!savedAs) return;
    const show = async () => {
      if (!(await transfers.show?.(savedAs)))
        tell("download", { said: `${savedAs} is not in Downloads any more` });
    };
    tell("download", {
      said: `${savedAs} is in Downloads`,
      ...(transfers.show && { does: { name: "Show", act: () => void show() } }),
      passes: true,
    });
  }
  return { isSaving, problem, save };
}
