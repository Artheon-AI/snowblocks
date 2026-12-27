// PROTOTYPE ONLY. The first minutes in a CRM: an empty one that asks for your mailbox or a few
// names, and the short list of first steps in its page list, which goes away once they are done.
import { Building2, Check, Circle, FileInput, Handshake, UserRound, X } from "lucide-react";
import { useState, type ReactNode } from "react";

import { cn } from "@/lib/utils";

import { appOf } from "../../../apps";
import { openSettings, useAdministrator, useBlocks, useManages } from "../../../nav";
import { AppIcon } from "../../../shared/identity";
import { Button } from "../../../ui/button";
import { Progress } from "../../../ui/progress";
import { Textarea } from "../../../ui/textarea";
import { openWindow, told } from "../actions";
import { createMany, recordsOf, useCrm, type Data } from "../model";
import { useConnect } from "./mailbox";
import { readNames, recordsFor } from "./paste";
import { placeOf } from "./parts";
import { change, connections, useConnections, useMailbox } from "./store";

export const isEmpty = (data: Data): boolean =>
  (["company", "person", "deal"] as const).every((kind) => recordsOf(data, kind).length === 0);

// ---------------------------------------------------------------- an empty CRM

export function FirstRun() {
  const other = useBlocks().find(
    (block) => block.kind === "external" && appOf(block.app)?.job === "crm",
  );
  const [text, setText] = useState("");
  return (
    <div className="page-in min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex w-full max-w-xl flex-col gap-(--space-7) px-4 py-(--space-10) sm:px-8">
        <h1 className="type-display text-2xl text-balance">Who do you do business with?</h1>
        <FromMail first={!text.trim()} />
        <FromNames other={other?.name} text={text} setText={setText} />
        <section aria-label="One by one" className="flex flex-wrap items-center gap-2">
          <span className="mr-1 text-text-2">Or add one by hand</span>
          <Button variant="outline" onClick={() => openWindow("new-company")}>
            <Building2 data-icon="inline-start" />
            Company
          </Button>
          <Button variant="outline" onClick={() => openWindow("new-contact")}>
            <UserRound data-icon="inline-start" />
            Contact
          </Button>
          <Button variant="outline" onClick={() => openWindow("new-deal")}>
            <Handshake data-icon="inline-start" />
            Deal
          </Button>
        </section>
      </div>
    </div>
  );
}

function FromMail({ first }: { first: boolean }) {
  const connect = useConnect();
  const { reading } = useConnections();
  const known = appOf("gmail");
  return (
    <section
      aria-label="From your mailbox"
      className="flex flex-wrap items-center gap-x-(--space-4) gap-y-(--space-3) rounded-xl surface-card p-(--space-4)"
    >
      {known && <AppIcon app={known} size="lg" />}
      <div className="min-w-0 flex-1 basis-56">
        <h2 className="type-title text-base">
          {reading ? "Reading your mailbox" : "From your mail and calendar"}
        </h2>
        <p className="text-pretty text-text-2">
          {reading
            ? `${String(reading.contacts)} contacts and ${String(reading.companies)} companies so far`
            : connect?.action === "Connect Google"
              ? "Everyone you wrote to or met, with their company."
              : (connect?.text ?? "No contacts were found in it.")}
        </p>
      </div>
      {!reading && connect?.action && (
        // Once names are typed, adding them is the next thing to do.
        <Button variant={first ? "default" : "outline"} onClick={connect.run}>
          {connect.action}
        </Button>
      )}
      {!reading && !connect && (
        <Button variant="outline" onClick={() => openWindow("connect")}>
          Read again
        </Button>
      )}
      {reading && (
        <Progress value={reading.done} aria-label="Reading your mailbox" className="basis-full" />
      )}
    </section>
  );
}

function FromNames({
  other,
  text,
  setText,
}: {
  /** The CRM the team keeps beside this one. */
  other: string | undefined;
  text: string;
  setText: (text: string) => void;
}) {
  const data = useCrm();
  const [over, setOver] = useState(false);
  const read = readNames(text);
  const made = recordsFor(data, read);
  const contacts = made.filter((record) => record.kind === "person").length;
  const companies = made.length - contacts;
  const say = (count: number, one: string, many: string) =>
    `${String(count)} ${count === 1 ? one : many}`;
  return (
    <section aria-label="From a list" className="flex flex-col gap-(--space-2)">
      <div className="flex items-center justify-between gap-3">
        <h2 className="type-title text-base">From a list</h2>
        <Button variant="ghost" size="sm" onClick={() => openWindow("import", { kind: "person" })}>
          <FileInput data-icon="inline-start" />
          {other ? `Import a file from ${other}` : "Import a file"}
        </Button>
      </div>
      <Textarea
        aria-label="Names to add"
        placeholder={
          "Paste names or email addresses, one a line\nJana Holm, jana@fjellpost.example, Fjellpost"
        }
        value={text}
        onChange={(event) => setText(event.target.value)}
        onDragOver={(event) => {
          event.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(event) => {
          const file = event.dataTransfer.files[0];
          if (!file) return;
          event.preventDefault();
          setOver(false);
          void file.text().then(setText);
        }}
        className={cn("min-h-28", over && "outline-2 outline-hair-3 outline-dashed")}
      />
      {read.length > 0 && (
        <>
          <ul
            aria-label="What is read from it"
            className="max-h-56 divide-y divide-hair overflow-y-auto rounded-xl border border-hair px-(--space-3)"
          >
            {read.map((person) => (
              <li
                key={person.email || person.name}
                className="grid grid-cols-[1fr_1fr] gap-x-3 py-(--space-1-5) sm:grid-cols-[1fr_1.4fr_1fr]"
              >
                <span className="truncate font-medium">{person.name}</span>
                <span className="truncate text-text-2">{person.email}</span>
                <span className="truncate text-text-2 max-sm:hidden">{person.company}</span>
              </li>
            ))}
          </ul>
          <Button
            className="self-end"
            disabled={made.length === 0}
            onClick={() => {
              const { commit } = createMany(`Added ${say(contacts, "contact", "contacts")}`, made);
              told(
                `${say(contacts, "contact", "contacts")} added`,
                commit,
                companies > 0 ? `With ${say(companies, "company", "companies")}` : undefined,
              );
            }}
          >
            Add {say(contacts, "contact", "contacts")}
          </Button>
        </>
      )}
    </section>
  );
}

// ---------------------------------------------------------------- the first steps

type Step = { id: string; name: string; done: boolean; run: () => void };

/** What there is left to do, or nothing once it is put away. */
export function useSteps(): Step[] {
  const data = useCrm();
  const own = useMailbox();
  const administrator = useAdministrator();
  const manages = useManages();
  const { seen, setupClosed } = useConnections();
  if (setupClosed) return [];
  const has = (kind: "company" | "person" | "deal") => recordsOf(data, kind).length > 0;
  const steps: Step[] = [
    ...(administrator
      ? [
          {
            id: "app",
            name: "Add the Google app",
            done: own !== "unset",
            run: () => openSettings(placeOf("app")),
          },
        ]
      : []),
    {
      id: "google",
      name: "Connect Google",
      done: own === "connected" || own === "lost",
      run: () => (own === "off" ? openWindow("connect") : openSettings(placeOf("mine"))),
    },
    {
      id: "records",
      name: "Bring in your contacts",
      done: has("person"),
      run: () => openWindow("import", { kind: "person" }),
    },
    ...(manages
      ? [
          {
            id: "stages",
            name: "Look at the stages",
            done: seen.includes("stages"),
            run: () => {
              change({ seen: [...connections().seen, "stages"] });
              openSettings("blocks/crm/pipeline");
            },
          },
        ]
      : []),
    {
      id: "deal",
      name: "Add the first deal",
      done: has("deal"),
      run: () => openWindow("new-deal"),
    },
  ];
  return steps.every((step) => step.done) ? [] : steps;
}

/** In the CRM's page list, after the lists. */
export function FirstSteps({ line }: { line: string }) {
  const steps = useSteps();
  if (steps.length === 0) return null;
  const done = steps.filter((step) => step.done).length;
  return (
    <section data-changes aria-label="First steps" className="group/steps flex flex-col gap-px">
      <div className="flex items-center gap-1 pt-(--space-4) pb-(--space-0-5) pl-2">
        <h3 className="flex-1 truncate text-xs font-medium text-faint">
          First steps{" "}
          <span className="font-normal tabular-nums">
            {done} of {steps.length}
          </span>
        </h3>
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label="Hide the first steps"
          title="Hide"
          onClick={() => change({ setupClosed: true })}
        >
          <X />
        </Button>
      </div>
      {steps.map((step) => (
        <StepLine key={step.id} step={step} className={line} />
      ))}
    </section>
  );
}
function StepLine({ step, className }: { step: Step; className: string }): ReactNode {
  const Icon = step.done ? Check : Circle;
  return (
    <button
      type="button"
      disabled={step.done}
      onClick={step.run}
      className={cn(className, step.done && "pointer-events-none text-text-3")}
    >
      <Icon
        aria-hidden
        className={cn("size-4 shrink-0", step.done ? "text-mark-green" : "text-icon")}
      />
      <span className={cn("truncate", step.done && "line-through decoration-hair-3")}>
        {step.name}
      </span>
      {step.done && <span className="sr-only">, done</span>}
    </button>
  );
}
