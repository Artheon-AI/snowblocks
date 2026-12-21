import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { host } from "@/lib/desktop";

const browserFailure = "Could not open your browser. Check your default browser, then try again.";
const messages = {
  denied: "Sign-in was cancelled in the browser.",
  cancelled: "",
  expired: "The sign-in request expired. Try again.",
  failed: "Could not finish signing in. Try again.",
  storage: "Could not save your session in the system keychain. Unlock it, then try again.",
};

/** Passwords belong in the system browser, so this app never shows a field for one. */
export function BrowserSignIn({
  instanceId,
  changed,
  refresh,
}: {
  instanceId: string;
  changed: () => void;
  refresh: () => void;
}) {
  const [attempt, setAttempt] = useState<{ id: string; check: string }>();
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState("");
  const waiting = useRef<string>(undefined);
  // Cancelling, leaving and starting again each make earlier answers late.
  const latest = useRef(0);
  useEffect(
    () => () => {
      latest.current++;
      if (waiting.current) void host.cancel(waiting.current);
    },
    [],
  );

  async function start() {
    if (pending) return;
    const own = ++latest.current;
    const late = () => own !== latest.current;
    setPending(true);
    setFailure("");
    try {
      const started = await host.begin(instanceId);
      if (late()) return void host.cancel(started.id);
      waiting.current = started.id;
      setAttempt(started);
      const outcome = await host.finish(started.id);
      // The session may be saved just before the person cancels.
      if (outcome === "connected") changed();
      if (late()) return;
      waiting.current = undefined;
      setAttempt(undefined);
      if (outcome !== "connected") setFailure(messages[outcome]);
    } catch (error) {
      if (late()) return;
      if (error === "replaced") return refresh();
      setFailure(
        error === "browser" ? browserFailure : "Could not start signing in. Select Retry.",
      );
    } finally {
      if (!late()) setPending(false);
    }
  }
  function cancel(id: string) {
    latest.current++;
    waiting.current = undefined;
    setAttempt(undefined);
    setPending(false);
    void host.cancel(id);
  }

  if (attempt)
    return (
      <section className="surface-card flex flex-col gap-4 rounded-xl p-4" role="status">
        <div className="flex flex-col gap-1">
          <h2 className="type-title text-lg">Continue in your browser</h2>
          <p className="text-text-2">Allow this app only if the browser shows the same code.</p>
        </div>
        <CheckCode value={attempt.check} />
        {failure && (
          <p role="alert" className="text-destructive">
            {failure}
          </p>
        )}
        <div className="flex gap-2">
          <Button variant="ghost" onClick={() => cancel(attempt.id)}>
            Cancel
          </Button>
          <Button
            variant="outline"
            className="flex-1"
            onClick={() => {
              setFailure("");
              host.reopen(attempt.id).catch(() => setFailure(browserFailure));
            }}
          >
            Open browser again
          </Button>
        </div>
      </section>
    );
  return (
    <>
      {failure && (
        <p role="alert" className="text-destructive">
          {failure}
        </p>
      )}
      <Button onClick={() => void start()} disabled={pending} focusableWhenDisabled>
        {pending ? "Opening your browser…" : "Sign in with your browser"}
      </Button>
    </>
  );
}

export function CheckCode({ value }: { value: string }) {
  return (
    <code className="rounded-lg bg-(--wash) py-3 text-center text-xl tracking-widest">{value}</code>
  );
}

export function BrowserSetup() {
  const [failed, setFailed] = useState(false);
  return (
    <div className="flex flex-col gap-3">
      <p className="text-text-2">
        Create the administrator in your browser. Then return here and select Retry.
      </p>
      {failed && (
        <p role="alert" className="text-destructive">
          {browserFailure}
        </p>
      )}
      <Button
        onClick={() => {
          setFailed(false);
          host.openInstance().catch(() => setFailed(true));
        }}
      >
        Open in browser
      </Button>
    </div>
  );
}
