import { useRef, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { useHandOn } from "@/lib/focus";
import { useVersion, type VersionProps } from "./queries";

type Way = {
  open: () => void;
  /** Take the keyboard, which was on the notice that goes away. */
  leave: () => void;
};

/**
 * Tells an administrator once about each newer version, and why an update did not work. The
 * instance remembers what they dismissed, so no other device of theirs says it again.
 */
export function VersionNotice({ open, leave, ...props }: VersionProps & Way) {
  const { version, note, options, change } = useVersion(props);
  const notice = version?.notice;
  if (!version || !notice) return null;
  const { newest, last, running } = version;
  function dismiss() {
    note((known) => ({ ...known, notice: null }));
    const body = { actor: props.actor, notice: notice! };
    // Whoever dismisses it may close the page in the same moment.
    void change(() =>
      props.client.POST("/api/version/dismiss", { ...options(), keepalive: true, body }),
    );
  }
  const failed = notice.startsWith("failed");
  return (
    <Notice leave={leave}>
      <div role="status" className="flex flex-col gap-0.5">
        <p className="font-medium wrap-anywhere">
          {failed
            ? `The update${last?.to ? ` to ${last.to}` : ""} didn’t work`
            : `Snowblocks ${newest?.version ?? ""} is available`}
        </p>
        <p className="text-pretty wrap-anywhere text-text-2">
          {failed
            ? `Snowblocks ${running} runs ${last?.ended === "returned" ? "again" : "as before"}. Nothing was lost. ${last?.problem?.message ?? ""}`
            : "Update when it suits you. It takes about a minute."}
        </p>
      </div>
      <div className="flex justify-end gap-2">
        <Button variant="ghost" className="max-sm:h-11" onClick={dismiss}>
          {failed ? "Dismiss" : "Not now"}
        </Button>
        <Button
          variant="outline"
          className="max-sm:h-11"
          onClick={() => {
            dismiss();
            open();
          }}
        >
          Open settings
        </Button>
      </div>
    </Notice>
  );
}

function Notice({ leave, children }: { leave: () => void; children: ReactNode }) {
  const section = useRef<HTMLElement>(null);
  useHandOn(section, leave);
  return (
    <section
      ref={section}
      aria-label="Snowblocks version"
      className="pointer-events-auto flex flex-col gap-2 rounded-xl border border-hair-2 bg-popover p-3 shadow-(--sh-toast)"
    >
      {children}
    </section>
  );
}
