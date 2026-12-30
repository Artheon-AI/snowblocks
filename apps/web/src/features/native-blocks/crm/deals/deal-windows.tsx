import { Dialog } from "@base-ui/react/dialog";
import { useCallback, useRef, useState } from "react";

import { Scrim } from "@/components/window";
import type { Asking } from "./ending";
import { LostWindow } from "./lost";
import { PauseWindow } from "./pause";

/** What a window asks now. It keeps that while it fades out. */
export function useAsking() {
  const [asked, setAsked] = useState<{ asking: Asking; at: number; isOpen: boolean }>();
  const opener = useRef<Element>(null);
  const ask = useCallback((asking: Asking) => {
    // A menu or a list that somebody chose from gives the keyboard back first.
    setTimeout(() => {
      opener.current = document.activeElement;
      setAsked((last) => ({ asking, at: (last?.at ?? 0) + 1, isOpen: true }));
    });
  }, []);
  const close = useCallback(() => setAsked((last) => last && { ...last, isOpen: false }), []);
  return { asked, ask, close, opener };
}

/** What has to be said before a deal is lost or rests. */
export function DealWindows({ asked, close, opener }: Omit<ReturnType<typeof useAsking>, "ask">) {
  const finalFocus = () => {
    const from = opener.current;
    return from instanceof HTMLElement && from.isConnected ? from : true;
  };
  return (
    <Dialog.Root
      open={!!asked?.isOpen}
      // A stray click must not throw away what someone typed.
      disablePointerDismissal
      onOpenChange={(open) => !open && close()}
    >
      <Dialog.Portal>
        <Scrim />
        {asked &&
          (asked.asking.window === "lost" ? (
            <LostWindow key={asked.at} asking={asked.asking} {...{ close, finalFocus }} />
          ) : (
            <PauseWindow key={asked.at} id={asked.asking.id} {...{ close, finalFocus }} />
          ))}
      </Dialog.Portal>
    </Dialog.Root>
  );
}
