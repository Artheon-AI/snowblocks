import { Input } from "@base-ui/react/input";
import { Check, Copy } from "lucide-react";
import { useEffect, useId, useRef, useState, type RefObject } from "react";

import { Button } from "@/components/ui/button";
import { useHandOn } from "@/lib/focus";

/** The only moment in which anyone sees a link that was just made. */
export function CopyLink({
  label,
  link,
  hint,
  copied: after,
  first,
  leave,
  done,
}: {
  label: string;
  link: string;
  /** What to know before copying it, and after. */
  hint: string;
  copied: string;
  /** What gets the keyboard first. */
  first?: RefObject<HTMLButtonElement | null>;
  leave: () => void;
  done: () => void;
}) {
  const id = useId();
  const field = useRef<HTMLInputElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const start = first ?? button;
  useHandOn(panel, leave);
  const [copied, setCopied] = useState<boolean>();
  // It replaces the control that asked for it.
  useEffect(() => start.current?.focus(), [start]);
  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      // Without HTTPS or the permission a browser may still copy what is selected.
      field.current?.select();
      let done = false;
      try {
        done = document.execCommand("copy");
      } catch {
        // The person copies it themselves.
      }
      setCopied(done);
    }
  }
  const Icon = copied ? Check : Copy;
  return (
    <div ref={panel} className="flex flex-col gap-(--space-1-5)">
      <label className="font-medium wrap-anywhere" htmlFor={id}>
        {label}
      </label>
      <div className="relative">
        <Input
          ref={field}
          id={id}
          readOnly
          value={link}
          spellCheck={false}
          onFocus={(event) => event.currentTarget.select()}
          className="surface-field h-11 w-full min-w-0 rounded-lg pr-12 pl-2.5 font-mono text-xs font-normal outline-offset-1 focus-visible:outline-2 sm:h-(--ctl-lg) sm:pr-10"
        />
        <button
          ref={start}
          type="button"
          aria-label="Copy link"
          title="Copy link"
          onClick={() => void copy()}
          className="press absolute inset-y-0 right-0 grid w-11 cursor-pointer place-items-center rounded-lg text-icon hover:text-foreground sm:w-9"
        >
          <Icon aria-hidden className={"size-4 " + (copied ? "text-mark-green" : "")} />
        </button>
      </div>
      <p role="status" className="text-pretty text-text-2">
        {copied
          ? after
          : copied === false
            ? "Your browser didn’t let us copy it. The link is selected, so you can copy it yourself."
            : hint}
      </p>
      <Button className="mt-(--space-2-5) self-end max-sm:h-11 max-sm:w-full" onClick={done}>
        Done
      </Button>
    </div>
  );
}
