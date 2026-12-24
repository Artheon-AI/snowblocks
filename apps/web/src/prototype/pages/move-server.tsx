// PROTOTYPE ONLY. From a person's own machine to a server. It starts like a new installation: the
// same command, the same link. Pasting it here fills that server instead of creating an account.
import { Check } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { toast } from "sonner";

import { cn } from "@/lib/utils";

import { closeOverlay } from "../nav";
import { SERVER_IP } from "../shared/address";
import { setTweak } from "../tweaks";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog";
import { Field, FieldLabel } from "../ui/field";
import { Input } from "../ui/input";
import { Spinner } from "../ui/spinner";
import { INSTALL } from "./install";
import { CodeBlock } from "./settings-parts";

const STEPS = ["Copy your data", "Check the copy", "Start on the server"];

export function MoveToServer() {
  const id = useId();
  const [link, setLink] = useState("");
  /** Null until the link is pasted, then how many steps are done. */
  const [done, setDone] = useState<number | null>(null);
  const finished = done !== null && done >= STEPS.length;

  useEffect(() => {
    if (done === null || finished) return undefined;
    const timer = window.setTimeout(() => setDone(done + 1), 1000);
    return () => window.clearTimeout(timer);
  }, [done, finished]);

  const finish = () => {
    setTweak("domain", "ip");
    closeOverlay();
    toast("Snowblocks runs on your server now");
  };

  return (
    <Dialog open onOpenChange={(open) => !open && (finished ? finish() : closeOverlay())}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{finished ? "Moved to your server" : "Move to a server"}</DialogTitle>
          <DialogDescription className="text-pretty">
            {finished
              ? `Open it at ${SERVER_IP} from any device. The copy on this machine is stopped and kept.`
              : done === null
                ? "Run this on the server, then paste the link it gives you."
                : "Nobody can make changes until this is done."}
          </DialogDescription>
        </DialogHeader>
        {done === null ? (
          <form
            id={`${id}-form`}
            className="flex min-w-0 flex-col gap-(--space-4)"
            onSubmit={(event) => {
              event.preventDefault();
              setDone(0);
            }}
          >
            <CodeBlock title="Terminal" code={INSTALL} />
            <Field>
              <FieldLabel htmlFor={id}>Setup link</FieldLabel>
              <Input
                id={id}
                value={link}
                onChange={(event) => setLink(event.target.value)}
                placeholder={`https://${SERVER_IP}/setup#…`}
                autoComplete="off"
                spellCheck={false}
              />
            </Field>
          </form>
        ) : (
          <Progress steps={STEPS} done={done} />
        )}
        <DialogFooter>
          {done === null ? (
            <>
              <Button variant="outline" onClick={closeOverlay}>
                Cancel
              </Button>
              <Button type="submit" form={`${id}-form`}>
                Move
              </Button>
            </>
          ) : (
            <Button disabled={!finished} onClick={finish}>
              Done
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** What is done, what runs and what is left. Also used while this machine is set up. */
export function Progress({ steps, done }: { steps: string[]; done: number }) {
  return (
    <ul className="flex flex-col gap-(--space-2-5) text-sm" aria-live="polite">
      {steps.map((label, index) => (
        <li
          key={label}
          className={cn("flex items-center gap-2.5", index > done && "text-muted-foreground")}
        >
          {index < done ? (
            <Check className="size-4 text-success" />
          ) : index === done ? (
            <Spinner className="size-4" />
          ) : (
            <span className="grid size-4 place-items-center">
              <span className="size-1.5 rounded-full bg-hair-3" />
            </span>
          )}
          {label}
        </li>
      ))}
    </ul>
  );
}
