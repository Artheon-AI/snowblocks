import { Input } from "@base-ui/react/input";
import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";

import { Button } from "@/components/ui/button";
import { useHandOn } from "@/lib/focus";

/** The only moment in which anyone sees a link that was just made. */
export function CopyLink({
  label,
  link,
  hint,
  copied: after,
  copyFirst = true,
  first,
  leave,
  done,
  children,
}: {
  label: string;
  link: string;
  /** What to know before copying it, and after. */
  hint: string;
  copied: string;
  /** Whether copying is what someone does next. */
  copyFirst?: boolean;
  /** What gets the keyboard first. */
  first: RefObject<HTMLButtonElement | null>;
  leave: () => void;
  done: () => void;
  children?: ReactNode;
}) {
  const field = useRef<HTMLInputElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  useHandOn(panel, leave);
  const [copied, setCopied] = useState<boolean>();
  // It replaces the control that asked for it.
  useEffect(() => first.current?.focus(), [first]);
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
  const copies = (
    <Button
      ref={copyFirst ? first : undefined}
      size="sm"
      variant={copyFirst ? "default" : "outline"}
      className="max-sm:h-11 max-sm:flex-1"
      onClick={() => void copy()}
    >
      Copy link
    </Button>
  );
  const closes = (
    <Button
      ref={copyFirst ? undefined : first}
      size="sm"
      variant={copyFirst ? "ghost" : "default"}
      className="max-sm:h-11 max-sm:flex-1"
      onClick={done}
    >
      Done
    </Button>
  );
  return (
    <div ref={panel} className="flex flex-col gap-2 py-3">
      {children}
      <label className="flex flex-col gap-1.5 font-medium wrap-anywhere">
        {label}
        <Input
          ref={field}
          readOnly
          value={link}
          spellCheck={false}
          onFocus={(event) => event.currentTarget.select()}
          className="surface-field h-11 min-w-0 rounded-lg px-2.5 font-mono text-xs font-normal outline-offset-1 focus-visible:outline-2 sm:h-9"
        />
      </label>
      <p role="status" className="text-pretty text-text-2">
        {copied
          ? after
          : copied === false
            ? "Your browser didn’t allow copying. The link is selected, so copy it from the field."
            : hint}
      </p>
      <div className="flex gap-2">
        {copyFirst ? copies : closes}
        {copyFirst ? closes : copies}
      </div>
    </div>
  );
}
