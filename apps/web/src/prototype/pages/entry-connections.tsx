// PROTOTYPE ONLY. The desktop app knows several instances, each with an account and workspaces of its
// own. This is the list of them, and what can be wrong with one.
import { ChevronRight, Plus } from "lucide-react";
import { useState } from "react";

import { INSTANCES, WORKSPACES, type Instance } from "../data";
import { closeOverlay, switchWorkspace, useWorkspace } from "../nav";
import { Question } from "../shared/form-window";
import { Button } from "../ui/button";
import { Card, CardContent, CardFooter } from "../ui/card";
import { enter, Head, OWN_DOMAIN, Said, show, submit, TextField } from "./entry-parts";

/** Forgotten in this session. The page is drawn anew each time, so it is kept out here. */
const forgotten = new Set<string>();
const hostOf = (instance: Instance) => (instance.kind === "local" ? "this machine" : instance.host);

export function Connections() {
  const { instance: current } = useWorkspace();
  const [asked, setAsked] = useState<Instance>();
  const [notice, setNotice] = useState("");
  return (
    <>
      <Card className="gap-(--space-3) pb-0">
        <Head title="Connections">Each one is separate and doesn’t know about the others.</Head>
        <p role="status" className="px-(--card-spacing) text-pretty empty:hidden">
          {notice}
        </p>
        <ul className="flex flex-col divide-y border-t">
          {INSTANCES.filter((instance) => !forgotten.has(instance.id)).map((instance) => {
            const host = hostOf(instance);
            return (
              <li key={instance.id} className="flex flex-col">
                <button
                  type="button"
                  aria-current={instance.id === current.id || undefined}
                  onClick={() => {
                    if (instance.id === current.id) return closeOverlay();
                    if (instance.status === "signed-out") return show("signin");
                    const first = WORKSPACES.find((entry) => entry.instance === instance.id);
                    closeOverlay();
                    if (first) switchWorkspace(first.id);
                  }}
                  className="flex items-center gap-3 px-(--space-4) pt-(--space-3) pb-1 text-left outline-none hover:bg-(--wash-hover) focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                >
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="font-medium wrap-anywhere">
                      {instance.kind === "local" ? instance.name : host}
                    </span>
                    <span className="text-text-2">
                      {instance.status === "signed-out"
                        ? "Logged out"
                        : `Signed in as ${instance.account.username}`}
                    </span>
                  </span>
                  <ChevronRight className="size-4 shrink-0 text-icon" />
                </button>
                <div className="flex gap-1 px-(--space-2) pb-(--space-2)">
                  {instance.kind === "server" && (
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={`New address for ${host}`}
                      onClick={() => show("new-address")}
                    >
                      New address
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={`Forget ${host}`}
                    onClick={() => setAsked(instance)}
                  >
                    Forget
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
        <CardFooter>
          <Button className="w-full" onClick={() => show("where")}>
            <Plus data-icon="inline-start" />
            Connect another
          </Button>
        </CardFooter>
      </Card>
      {asked && (
        <Question
          title={`Forget ${hostOf(asked)}?`}
          text="This logs you out there and forgets your tabs and recent places. Your account and workspaces stay."
          action="Forget"
          destructive
          close={() => setAsked(undefined)}
          onConfirm={() => {
            forgotten.add(asked.id);
            setNotice(`${asked.kind === "local" ? asked.name : asked.host} is forgotten.`);
            setAsked(undefined);
          }}
        />
      )}
    </>
  );
}

/** Its people opened it somewhere else, so the app has to learn where. */
export function NewAddress() {
  return (
    <form onSubmit={submit(() => show("signin"))}>
      <Card>
        <Head title={`New address for ${OWN_DOMAIN}`}>Your tabs stay, but you sign in again.</Head>
        <CardContent>
          <TextField
            label="Instance address"
            value={`https://${OWN_DOMAIN}`}
            autoComplete="off"
            autoFocus
          />
        </CardContent>
        <CardFooter>
          <Button type="submit" className="w-full">
            Connect
          </Button>
        </CardFooter>
      </Card>
    </form>
  );
}

const ID = "7c1e0f52-3b1d-4d0a-9a57-1f6f0f3f2b11";

/** What can stand between the app and an instance it knows. */
export function ConnectionEnds({ step }: { step: string }) {
  if (step === "known") {
    return (
      <Said
        title="You already use this Snowblocks"
        text={`203.0.113.24 says it’s the one you know at ${OWN_DOMAIN}. Both addresses can work. To use the new one, sign in again there. If you didn’t expect this, keep the one you have.`}
      >
        <Button onClick={enter}>Keep {OWN_DOMAIN}</Button>
        <Button variant="outline" onClick={() => show("signin")}>
          Use 203.0.113.24 from now on
        </Button>
      </Said>
    );
  }
  if (step === "replaced") {
    return (
      <Said
        title="Another Snowblocks answers at this address"
        text="It isn’t the one you used here, so nothing was sent. If yours moved, give it its new address under Connections. If it was set up again, ask whoever runs it if this is the right one."
      >
        <p className="text-text-2">
          ID of the new one
          <code className="block font-mono text-xs break-all text-foreground">{ID}</code>
        </p>
        <Button onClick={() => show("signin")}>Use the new one</Button>
        <Button variant="outline" onClick={() => show("connections")}>
          Connections
        </Button>
      </Said>
    );
  }
  if (step === "different") {
    return (
      <Said
        title="This address now serves a different instance"
        text="Check the new instance ID with the operator before continuing."
      >
        <code className="font-mono text-xs break-all">{ID}</code>
        <Button onClick={() => show("signin")}>Use this instance</Button>
      </Said>
    );
  }
  if (step === "app-too-old") {
    return (
      <Said
        title="This app is too old for this instance"
        text="Update the Snowblocks app on this machine, then open it again. Until then it doesn’t sign in or save anything here."
      >
        <Button variant="outline" onClick={() => show("connections")}>
          Connections
        </Button>
      </Said>
    );
  }
  if (step === "server-too-old") {
    return (
      <Said
        title="This instance is too old for this app"
        text="Ask an administrator of the instance to update it, then select Retry. Until then the app doesn’t sign in or save anything here."
      >
        <Button onClick={enter}>Retry</Button>
        <Button variant="outline" onClick={() => show("connections")}>
          Connections
        </Button>
      </Said>
    );
  }
  return null;
}
