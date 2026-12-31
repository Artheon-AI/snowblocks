import type { QueryClient } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";

import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { describeTrouble, troubleIn } from "@/lib/machine";
import { Losing } from "@/sync/losing";

/** A question about the server on this machine. It stays until what they chose is done. */
function Question({
  open,
  close,
  title,
  text,
  action,
  destructive = false,
  answer,
  children,
}: {
  open: boolean;
  close: () => void;
  title: string;
  text: string;
  /** What the button says before, and while it happens. */
  action: [string, string];
  destructive?: boolean;
  /** Fails with a `Trouble`. */
  answer: () => Promise<void>;
  children?: (pending: boolean) => ReactNode;
}) {
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState("");
  async function confirm() {
    if (pending) return;
    setPending(true);
    setFailure("");
    try {
      await answer();
    } catch (error) {
      setFailure(describeTrouble(troubleIn(error)));
    }
    setPending(false);
  }
  return (
    <AlertDialog
      open={open}
      onOpenChange={(value) => {
        if (value || pending) return;
        setFailure("");
        close();
      }}
    >
      <AlertDialogContent>
        <AlertDialogTitle>{title}</AlertDialogTitle>
        <AlertDialogDescription>{text}</AlertDialogDescription>
        {children?.(pending)}
        {failure && (
          <p role="alert" className="text-pretty wrap-anywhere text-destructive">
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
            variant={destructive ? "destructive" : "default"}
            className="max-sm:h-11 max-sm:flex-1"
            disabled={pending}
            focusableWhenDisabled
            onClick={() => void confirm()}
          >
            {action[pending ? 1 : 0]}
          </Button>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  );
}

type Asked = { open: boolean; close: () => void };

export function StopQuestion({ stop, ...asked }: Asked & { stop: () => Promise<void> }) {
  return (
    <Question
      {...asked}
      title="Stop Snowblocks?"
      text="You and your agents can’t use it until you start it again. Your data stays."
      action={["Stop", "Stopping…"]}
      answer={stop}
    />
  );
}

export function RemoveQuestion({
  cache,
  remove,
  ...asked
}: Asked & { cache: QueryClient; remove: (data: boolean) => Promise<void> }) {
  const [data, setData] = useState(false);
  return (
    <Question
      {...asked}
      close={() => {
        setData(false);
        asked.close();
      }}
      title="Remove Snowblocks from this machine?"
      text="It stops and no longer starts by itself. Your data stays here unless you delete it too."
      action={[data ? "Remove and delete data" : "Remove", "Removing…"]}
      destructive
      answer={() => remove(data)}
    >
      {(pending) => (
        <>
          <Losing cache={cache} />
          <label className="flex cursor-pointer items-start gap-2.5 py-1">
            <Checkbox
              checked={data}
              disabled={pending}
              onCheckedChange={setData}
              className="mt-0.5"
            />
            <span className="text-pretty">
              Also delete all workspaces, accounts and files on it. This can’t be undone.
            </span>
          </label>
        </>
      )}
    </Question>
  );
}
