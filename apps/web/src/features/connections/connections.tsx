import { ChevronRight, Plus } from "lucide-react";
import { useRef, useState } from "react";

import { Back } from "@/components/back";
import { StatusPanel } from "@/components/status-panel";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { describeConnection, inText, useDesktop, type Connection } from "@/lib/desktop";
import { continueHere } from "@/lib/focus";
import { isOwn } from "@/lib/machine";
import { Losing } from "@/sync/losing";
import { forgetWritings } from "@/sync/records/writings";
import { unsaved } from "@/sync/unsaved";
import { describeState, useElsewhere, type Elsewhere } from "./elsewhere";

/** Every instance this app knows: open one, say that it moved, or forget it. */
export function Connections({
  notice,
  current,
  open,
  add,
  move,
  forget,
  back,
}: {
  /** What became of the last one. */
  notice: string;
  /** The one they came from. */
  current: Connection | undefined;
  open: (connection: Connection) => void;
  add: () => void;
  move: (connection: Connection) => void;
  /** Fails like `host.forget`. */
  forget: (connection: Connection) => Promise<void>;
  back: (() => void) | undefined;
}) {
  const desktop = useDesktop()!;
  const { list } = useElsewhere();
  const [asked, setAsked] = useState<Elsewhere>();
  const [asking, setAsking] = useState(false);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState("");
  const title = useRef<HTMLHeadingElement>(null);
  const opener = useRef<HTMLButtonElement>(null);

  async function confirm() {
    if (pending || !asked) return;
    setPending(true);
    setFailure("");
    try {
      await forget(asked.connection);
      // They were told. What others wrote there stays for them.
      if (asked.known) forgetWritings(asked.known.actor);
      setAsking(false);
    } catch (error) {
      // It is gone already, whoever did it.
      if (error === "moved") setAsking(false);
      else setFailure(describeConnection(error));
    }
    setPending(false);
  }

  return (
    <StatusPanel
      header={
        <header className="flex flex-col gap-1">
          <h1
            id="status-title"
            ref={(element) => {
              title.current = element;
              continueHere(element);
            }}
            tabIndex={-1}
            className="type-title text-xl outline-none"
          >
            Connections
          </h1>
          <p className="text-pretty text-text-2">
            Each one is separate and doesn’t know about the others.
          </p>
        </header>
      }
    >
      <p role="status" className="text-pretty wrap-anywhere empty:hidden">
        {notice}
      </p>
      <ul className="-mx-5 flex flex-col divide-y divide-hair border-y border-hair">
        {list.map((item) => {
          const { connection, host } = item;
          const changes = unsaved(item.unfinished);
          return (
            <li key={connection.id} className="flex flex-col">
              <button
                type="button"
                aria-current={connection.id === current?.id || undefined}
                className="flex min-h-14 items-center gap-3 px-4 pt-3 pb-1 text-left hover:bg-(--wash-hover) focus-visible:-outline-offset-2"
                onClick={() => open(connection)}
              >
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="font-medium wrap-anywhere">{host}</span>
                  <span className="wrap-anywhere text-text-2">
                    {describeState(item)}
                    {changes && ` · ${changes}`}
                  </span>
                </span>
                <ChevronRight aria-hidden className="size-4 shrink-0 text-icon" />
              </button>
              <div className="flex gap-1 px-2 pb-2">
                {!isOwn(connection.address) && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="max-sm:h-11"
                    aria-label={`New address for ${host}`}
                    onClick={() => move(connection)}
                  >
                    New address
                  </Button>
                )}
                <Button
                  variant="ghost"
                  size="sm"
                  className="max-sm:h-11"
                  aria-label={`Forget ${inText(host)}`}
                  onClick={(event) => {
                    opener.current = event.currentTarget;
                    setAsked(item);
                    setFailure("");
                    setAsking(true);
                  }}
                >
                  Forget
                </Button>
              </div>
            </li>
          );
        })}
      </ul>
      <div className="flex gap-2">
        {back && <Back onClick={back} />}
        <Button className="flex-1 max-sm:h-11" onClick={add}>
          <Plus data-icon="inline-start" />
          Connect another
        </Button>
      </div>
      <AlertDialog
        open={asking}
        onOpenChange={(value) => {
          if (!value && !pending) setAsking(false);
        }}
      >
        {asked && (
          <AlertDialogContent
            finalFocus={() => (opener.current?.isConnected ? opener.current : title.current)}
          >
            <AlertDialogTitle>Forget {inText(asked.host)}?</AlertDialogTitle>
            <AlertDialogDescription className="wrap-anywhere">
              This logs you out there and forgets your tabs and recent places. Your account and
              workspaces stay.
            </AlertDialogDescription>
            <Losing cache={desktop.sessionOf(asked.connection).cache} actor={asked.known?.actor} />
            {failure && (
              <p role="alert" className="text-pretty text-destructive">
                {failure}
              </p>
            )}
            <div className="mt-2 flex justify-end gap-2">
              <AlertDialogCancel
                disabled={pending}
                render={<Button variant="outline" className="max-sm:h-11 max-sm:flex-1" />}
              >
                Cancel
              </AlertDialogCancel>
              <Button
                variant="destructive"
                className="max-sm:h-11 max-sm:flex-1"
                disabled={pending}
                focusableWhenDisabled
                onClick={() => void confirm()}
              >
                {pending ? "Forgetting…" : "Forget"}
              </Button>
            </div>
          </AlertDialogContent>
        )}
      </AlertDialog>
    </StatusPanel>
  );
}

/** Ways to the other instances, for a page that cannot show this one. */
export function OtherConnections() {
  const desktop = useDesktop();
  const { list } = useElsewhere();
  if (!desktop || !list.length) return null;
  return (
    <nav aria-label="Your other connections" className="flex w-full flex-col gap-2">
      {list.map(({ connection, host }) => (
        <Button
          key={connection.id}
          variant="outline"
          className="justify-start max-sm:h-11"
          onClick={() => desktop.open(connection)}
        >
          <span className="truncate">Open {inText(host)}</span>
        </Button>
      ))}
    </nav>
  );
}
