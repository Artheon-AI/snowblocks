import { useEffect, useRef, useState } from "react";

import { describeLaunch, LaunchFailure, useLaunch } from "@/components/outside";
import { Button } from "@/components/ui/button";
import { host, tooOld, useDesktop } from "@/lib/desktop";
import { continueHere } from "@/lib/focus";

type Started = { id: string; check: string };
const messages = {
  denied: "Sign-in was cancelled in the browser.",
  cancelled: "",
  expired: "The sign-in request expired. Try again.",
  failed: "Could not finish signing in. Try again.",
  storage: "Could not keep you signed in. Unlock the system keychain, then try again.",
};

/** Passwords belong in the system browser, so this app never shows a field for one. */
export function BrowserSignIn({ changed, refresh }: { changed: () => void; refresh: () => void }) {
  const connection = useDesktop()!.connection!;
  const [attempt, setAttempt] = useState<Started>();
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
      const started = await host.begin(connection.id);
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
      if (error === "replaced" || tooOld(error)) return refresh();
      setFailure(describeLaunch(error));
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

  if (attempt) return <Waiting key={attempt.id} {...attempt} cancel={cancel} />;
  return (
    <>
      {failure && (
        <p role="alert" className="text-pretty text-destructive">
          {failure}
        </p>
      )}
      <Button
        ref={continueHere}
        onClick={() => void start()}
        disabled={pending}
        focusableWhenDisabled
      >
        {pending ? "Opening your browser…" : "Sign in with your browser"}
      </Button>
    </>
  );
}

function Waiting({ id, check, cancel }: Started & { cancel: (id: string) => void }) {
  const { failure, launch } = useLaunch();
  return (
    <section className="surface-card flex flex-col gap-4 rounded-xl p-4" role="status">
      <div className="flex flex-col gap-1">
        <h2 ref={continueHere} tabIndex={-1} className="type-title text-lg outline-none">
          Continue in your browser
        </h2>
        <p className="text-text-2">Only allow it if the browser shows the same code.</p>
      </div>
      <CheckCode value={check} />
      <LaunchFailure error={failure} />
      <div className="flex gap-2">
        <Button variant="ghost" onClick={() => cancel(id)}>
          Cancel
        </Button>
        <Button variant="outline" className="flex-1" onClick={() => launch(() => host.reopen(id))}>
          Open browser again
        </Button>
      </div>
    </section>
  );
}

export function CheckCode({ value }: { value: string }) {
  return (
    <code className="rounded-lg bg-(--wash) py-3 text-center text-xl tracking-widest">{value}</code>
  );
}

export function BrowserSetup() {
  const connection = useDesktop()!.connection!;
  const { failure, launch } = useLaunch();
  return (
    <div className="flex flex-col gap-3">
      <p className="text-text-2">
        Create your account in your browser, then come back and select Retry.
      </p>
      <LaunchFailure error={failure} />
      <Button onClick={() => launch(() => host.openInstance(connection.id))}>
        Open in browser
      </Button>
    </div>
  );
}
