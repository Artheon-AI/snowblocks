import { Bot } from "lucide-react";
import { useRef, useState } from "react";

import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { useAddresses } from "@/features/address/queries";
import { ask, privateRequest } from "@/lib/api";
import { ago, date } from "@/lib/dates";
import { useWhileShown } from "@/lib/while-shown";
import { ConnectAgent } from "./connect-agent";
import { useAgents, type Agent, type Whose } from "./queries";

/** The agents that work as someone, and how to connect one. */
export function AgentSettings(whose: Whose) {
  const addresses = useAddresses(whose.client, whose.actor, whose.signedOut);
  return (
    <>
      <ConnectedAgents {...whose} />
      <section aria-labelledby="connect-agent" className="flex flex-col gap-(--space-3)">
        <div className="flex flex-col gap-1">
          <h2 id="connect-agent" className="type-title text-lg">
            Connect an agent
          </h2>
          <p className="text-text-2">
            It works here as you, but can’t hand over or delete a workspace, or erase a contact for
            good.
          </p>
        </div>
        <div className="surface-card rounded-xl p-(--space-4)">
          <ConnectAgent addresses={addresses} />
        </div>
      </section>
    </>
  );
}

export function ConnectedAgents(whose: Whose) {
  const list = useAgents(whose);
  const { data, dataUpdatedAt } = list;
  const heading = useRef<HTMLHeadingElement>(null);
  const opener = useRef<HTMLElement>(null);
  const [asking, setAsking] = useState<Agent>();
  /** The question stays until its answer is known. */
  const [pending, setPending] = useState(false);
  const [said, setSaid] = useState("");
  return (
    <section aria-labelledby="agents" className="flex flex-col gap-(--space-3)">
      <h2 ref={heading} id="agents" tabIndex={-1} className="type-title w-fit text-lg outline-none">
        Connected agents
      </h2>
      <div className="surface-card rounded-xl px-(--space-4)">
        {list.isPending && (
          <div className="flex min-h-(--item-h) items-center py-(--space-2-5)">
            <p role="status" className="sr-only">
              Loading agents…
            </p>
            <span aria-hidden className="skeleton h-3 w-40 rounded-xs" />
          </div>
        )}
        {data?.length === 0 && <p className="py-(--space-4) text-text-2">No agent is connected.</p>}
        {!!data?.length && (
          <ul aria-label="Connected agents" className="divide-y divide-hair">
            {data.map((agent) => (
              <AgentRow
                key={agent.id}
                agent={agent}
                now={dataUpdatedAt}
                twin={data.some((one) => one !== agent && one.name === agent.name)}
                disconnect={(from) => {
                  opener.current = from;
                  setSaid("");
                  setAsking(agent);
                }}
              />
            ))}
          </ul>
        )}
        {list.isError && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-hair py-(--space-3) not-first:border-t">
            <p role="alert">
              {data
                ? "Could not check the agents. This list may be out of date."
                : "Could not load the agents."}
            </p>
            <Button
              variant="outline"
              className="max-sm:h-11"
              disabled={list.isFetching}
              focusableWhenDisabled
              onClick={() => {
                heading.current?.focus();
                void list.refetch();
              }}
            >
              Retry
            </Button>
          </div>
        )}
      </div>
      <p role="status" className="sr-only">
        {said}
      </p>
      <AlertDialog
        open={!!asking}
        onOpenChange={(open) => {
          if (!open && !pending) setAsking(undefined);
        }}
      >
        {asking && (
          <AlertDialogContent
            finalFocus={() => (opener.current?.isConnected ? opener.current : heading.current)}
          >
            <Disconnect
              {...{ ...whose, agent: asking, pending, setPending }}
              done={async () => {
                await list.refetch();
                setSaid(`${asking.name} is disconnected.`);
                setAsking(undefined);
              }}
            />
          </AlertDialogContent>
        )}
      </AlertDialog>
    </section>
  );
}

function AgentRow({
  agent: { name, goes_to, created_at, used_at },
  now,
  twin,
  disconnect,
}: {
  agent: Agent;
  /** When the instance said this. */
  now: number;
  /** Another one has the same name. */
  twin: boolean;
  disconnect: (from: HTMLElement) => void;
}) {
  const connected = `connected ${date(created_at)}, last used ${ago(used_at, now)}`;
  const note = goes_to ? `${goes_to}, ${connected}` : "C" + connected.slice(1);
  return (
    <li className="flex min-h-(--item-h) items-center gap-x-3 py-(--space-2-5)">
      <span
        aria-hidden
        className="grid size-7 shrink-0 place-items-center rounded-full bg-(--wash-press) [&_svg]:size-3.5"
      >
        <Bot />
      </span>
      <div className="min-w-0 flex-1">
        <p className="font-medium wrap-anywhere">
          <bdi>{name}</bdi>
        </p>
        <p className="text-xs text-pretty wrap-anywhere text-text-2">{note}</p>
      </div>
      <Button
        variant="outline"
        className="max-sm:h-11"
        aria-label={`Disconnect ${name}${twin ? `, ${note}` : ""}`}
        onClick={(event) => disconnect(event.currentTarget)}
      >
        Disconnect
      </Button>
    </li>
  );
}

function Disconnect({
  client,
  actor,
  signedOut,
  agent: { id, name },
  pending,
  setPending,
  done,
}: Whose & {
  agent: Agent;
  pending: boolean;
  setPending: (pending: boolean) => void;
  done: () => Promise<void>;
}) {
  const whileShown = useWhileShown();
  const [failed, setFailed] = useState(false);
  async function disconnect() {
    if (pending) return;
    setPending(true);
    setFailed(false);
    const refused = await ask(
      () =>
        client.POST("/api/agents/disconnect", {
          ...privateRequest,
          signal: AbortSignal.timeout(15000),
          body: { actor, agent_id: id },
        }),
      () => whileShown(signedOut),
    );
    if (refused) setFailed(true);
    else await done();
    setPending(false);
  }
  return (
    <>
      <AlertDialogTitle className="wrap-anywhere">
        Disconnect <bdi>{name}</bdi>?
      </AlertDialogTitle>
      <AlertDialogDescription>
        It can’t read or change anything here until you connect it again.
      </AlertDialogDescription>
      {failed && (
        <p role="alert" className="text-pretty text-destructive">
          Could not confirm that it’s disconnected. Try again.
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
          onClick={() => void disconnect()}
        >
          {pending ? "Disconnecting…" : "Disconnect"}
        </Button>
      </div>
    </>
  );
}
