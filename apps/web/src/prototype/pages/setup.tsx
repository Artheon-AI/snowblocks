// PROTOTYPE ONLY. First-run setup, five ways. All of them collect the same things (a name,
// native blocks, external apps, the person's own agent, a teammate) and end the same way: the
// chosen blocks are added to an otherwise empty workspace and Home opens.
// - wizard:    one question per screen, with the navigation filling in beside it.
// - checklist: only the name, then straight into the empty workspace.
// - onepage:   everything on one page with a summary that stays in view.
// - agent:     the person's own agent does the setup through Snowblocks MCP.
// - templates: pick a starting point, name it, done.
import { ArrowLeft, ArrowRight, Check, CircleCheck } from "lucide-react";
import { useEffect, useId, useState, type ReactNode } from "react";

import { cn } from "@/lib/utils";

import { AGENT } from "../data";
import { closeOverlay, go, useDevice, useWorkspace } from "../nav";
import { setTweak, useTweak } from "../tweaks";
import { Button } from "../ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "../ui/card";
import { Field, FieldContent, FieldDescription, FieldLabel, FieldTitle } from "../ui/field";
import { Input } from "../ui/input";
import { RadioGroup, RadioGroupItem } from "../ui/radio-group";
import { Spinner } from "../ui/spinner";
import { CodeBlock, McpSettings } from "./settings-parts";
import {
  BlockMarks,
  BlockPicker,
  blockOf,
  COPY,
  EXTERNAL,
  finishSetup,
  InviteFields,
  Lead,
  NATIVE,
  NavPreview,
  SetupFrame,
  useSetupDraft,
  type SetupDraft,
} from "./setup-parts";

export default function Setup() {
  const flow = useTweak("setup");
  return (
    <SetupFrame>
      {flow === "checklist" ? (
        <ChecklistFlow />
      ) : flow === "onepage" ? (
        <OnePageFlow />
      ) : flow === "agent" ? (
        <AgentFlow />
      ) : flow === "templates" ? (
        <TemplatesFlow />
      ) : (
        <WizardFlow />
      )}
    </SetupFrame>
  );
}

function NameField({
  draft,
  label = "Workspace name",
  autoFocus = false,
}: {
  draft: SetupDraft;
  label?: string;
  autoFocus?: boolean;
}) {
  const id = useId();
  return (
    <Field>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Input
        id={id}
        value={draft.name}
        onChange={(event) => draft.setName(event.target.value)}
        placeholder="Your company or team"
        autoComplete="off"
        autoFocus={autoFocus}
        className="h-9"
      />
      <FieldDescription>You can rename it later in settings.</FieldDescription>
    </Field>
  );
}

function AfterCopy({ copied }: { copied: boolean }) {
  return (
    <p className="text-[13px] text-pretty text-muted-foreground" aria-live="polite">
      {copied
        ? "Copied. Paste it into your agent's MCP settings. It signs in as you in the browser the first time it connects."
        : "You can also do this later, under Settings, Personal agents."}
    </p>
  );
}

// ---------------------------------------------------------------- wizard

const WIZARD_STEPS = ["Name", "Blocks", "Your apps", "Your agent", "A teammate"] as const;

function WizardFlow() {
  const draft = useSetupDraft();
  const { instance } = useWorkspace();
  const phone = useDevice() === "phone";
  const [step, setStep] = useState(0);
  const last = step === WIZARD_STEPS.length - 1;
  const named = draft.name.trim() !== "";
  const next = () => (last ? finishSetup(draft.picked) : setStep(step + 1));

  return (
    <div className="flex min-h-0 flex-1">
      <form
        className="flex min-w-0 flex-1 flex-col"
        onSubmit={(event) => {
          event.preventDefault();
          if (named) next();
        }}
      >
        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto flex w-full max-w-xl flex-col gap-7 px-5 pt-8 pb-10 sm:px-8 sm:pt-14">
            <ol aria-label="Steps" className="flex items-center gap-1.5">
              {WIZARD_STEPS.map((label, index) => (
                <li
                  key={label}
                  aria-current={index === step ? "step" : undefined}
                  className={cn(
                    "h-1 w-6 rounded-full",
                    index <= step ? "bg-foreground" : "bg-border",
                    index < step && "opacity-40",
                  )}
                >
                  <span className="sr-only">{label}</span>
                </li>
              ))}
              <li aria-hidden className="pl-2 text-xs text-muted-foreground">
                {step + 1} of {WIZARD_STEPS.length}, {WIZARD_STEPS[step]?.toLowerCase()}
              </li>
            </ol>

            {phone && step > 0 && step < 3 && (
              <div className="flex items-center gap-2 rounded-lg border bg-sidebar px-3 py-2">
                <span className="truncate text-[13px] font-medium">{draft.name}</span>
                {draft.picked.length === 0 ? (
                  <span className="text-xs text-muted-foreground">No blocks yet</span>
                ) : (
                  <BlockMarks ids={draft.picked} className="ml-auto justify-end" />
                )}
              </div>
            )}

            {step === 0 && (
              <>
                <Lead title="What is this workspace called?">{COPY.workspace}</Lead>
                <NameField draft={draft} autoFocus />
              </>
            )}
            {step === 1 && (
              <>
                <Lead title="Which blocks do you want to start with?">
                  {COPY.block} These are native blocks, built and maintained by Snowblocks.
                </Lead>
                <BlockPicker blocks={NATIVE} picked={draft.picked} onToggle={draft.toggle} />
              </>
            )}
            {step === 2 && (
              <>
                <Lead title="Which apps do you already use?">{COPY.external}</Lead>
                <BlockPicker
                  dense
                  blocks={EXTERNAL}
                  picked={draft.picked}
                  onToggle={draft.toggle}
                />
              </>
            )}
            {step === 3 && (
              <>
                <Lead title="Connect your own agent">{COPY.agent}</Lead>
                <div className="flex flex-col gap-3">
                  <McpSettings instance={instance} onCopied={() => draft.setCopied(true)} />
                  <AfterCopy copied={draft.copied} />
                </div>
              </>
            )}
            {step === 4 && (
              <>
                <Lead title="Invite a teammate">
                  One person is enough to start, and you can leave this empty. Invite the rest from
                  Settings, Members.
                </Lead>
                <InviteFields
                  emails={draft.invite}
                  onEmails={draft.setInvite}
                  role={draft.role}
                  onRole={draft.setRole}
                  instance={instance}
                  workspaceName={draft.name}
                />
              </>
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2 border-t px-5 py-3 sm:px-8">
          {step > 0 && (
            <Button type="button" variant="ghost" onClick={() => setStep(step - 1)}>
              <ArrowLeft data-icon="inline-start" />
              Back
            </Button>
          )}
          <div className="ml-auto flex items-center gap-2">
            {step > 0 && !last && (
              <Button type="button" variant="ghost" onClick={next}>
                Skip
              </Button>
            )}
            <Button type="submit" disabled={!named}>
              {last
                ? draft.invite.trim() === ""
                  ? "Create workspace"
                  : "Invite and create"
                : "Continue"}
              {!last && <ArrowRight data-icon="inline-end" />}
            </Button>
          </div>
        </div>
      </form>

      {!phone && (
        <aside className="hidden w-[22rem] shrink-0 flex-col items-center gap-3 overflow-y-auto border-l bg-muted/30 px-6 pt-14 pb-8 md:flex">
          <NavPreview name={draft.name} picked={draft.picked} />
          <p className="w-60 text-xs text-pretty text-muted-foreground">
            {step < 3
              ? "This is the navigation of your workspace so far."
              : draft.copied
                ? `Your agent will see these blocks through Snowblocks MCP.`
                : "Your agent and your teammate will see the same blocks."}
          </p>
        </aside>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- checklist

const LATER = [
  "Add blocks",
  "Bring the apps you already use",
  "Connect your own agent",
  "Invite a teammate",
];

function ChecklistFlow() {
  const draft = useSetupDraft();
  const named = draft.name.trim() !== "";
  return (
    <div className="flex min-h-0 flex-1 overflow-y-auto bg-muted/30 px-4 py-10">
      <form
        className="m-auto w-full max-w-sm"
        onSubmit={(event) => {
          event.preventDefault();
          if (!named) return;
          setTweak("scenario", "first");
          closeOverlay();
          go("home");
        }}
      >
        <Card>
          <CardHeader>
            <CardTitle>Name your workspace</CardTitle>
            <CardDescription>{COPY.workspace}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-5">
            <NameField draft={draft} autoFocus />
            <div className="flex flex-col gap-2 text-[13px]">
              <p className="text-pretty text-muted-foreground">
                That is all for now. You land in the empty workspace, and Home keeps a short list
                for when you are ready:
              </p>
              <ul className="flex flex-col gap-1.5">
                {LATER.map((item) => (
                  <li key={item} className="flex items-center gap-2">
                    <span
                      aria-hidden
                      className="size-3.5 shrink-0 rounded-full border border-muted-foreground/40"
                    />
                    {item}
                  </li>
                ))}
              </ul>
              <p className="text-muted-foreground">Nothing on it is required.</p>
            </div>
          </CardContent>
          <CardFooter>
            <Button type="submit" disabled={!named} className="w-full">
              Create and open {named ? draft.name.trim() : "the workspace"}
            </Button>
          </CardFooter>
        </Card>
      </form>
    </div>
  );
}

// ---------------------------------------------------------------- one page

function PageSection({
  title,
  note,
  children,
}: {
  title: string;
  note: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-4 border-t pt-7 first:border-t-0 first:pt-0">
      <div className="flex flex-col gap-1">
        <h2 className="text-base font-semibold">{title}</h2>
        <p className="max-w-[62ch] text-pretty text-muted-foreground">{note}</p>
      </div>
      {children}
    </section>
  );
}

function OnePageFlow() {
  const draft = useSetupDraft();
  const { instance } = useWorkspace();
  const phone = useDevice() === "phone";
  const named = draft.name.trim() !== "";
  const native = draft.picked.filter((id) => blockOf(id)?.kind === "native");
  const external = draft.picked.filter((id) => blockOf(id)?.kind === "external");
  const create = () => {
    if (named) finishSetup(draft.picked);
  };
  const facts: [label: string, value: ReactNode][] = [
    [
      "Blocks",
      native.length === 0 ? "None yet" : <BlockMarks ids={native} className="justify-end" />,
    ],
    [
      "Your apps",
      external.length === 0 ? "None yet" : <BlockMarks ids={external} className="justify-end" />,
    ],
    ["Your agent", draft.copied ? "Settings copied" : "Not connected"],
    ["Team", draft.invite.trim() === "" ? "Only you" : draft.invite.trim()],
  ];

  return (
    <form
      className="flex min-h-0 flex-1 flex-col"
      onSubmit={(event) => {
        event.preventDefault();
        create();
      }}
    >
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex w-full max-w-5xl items-start gap-12 px-5 pt-8 pb-16 sm:px-8 sm:pt-12">
          <div className="flex min-w-0 flex-1 flex-col gap-8">
            <Lead title="Set up your workspace">
              Only the name is required. Everything else can wait until you need it.
            </Lead>
            <div className="flex flex-col gap-7">
              <PageSection title="Name" note={COPY.workspace}>
                <div className="max-w-sm">
                  <NameField draft={draft} />
                </div>
              </PageSection>
              <PageSection title="Blocks" note={COPY.block}>
                <BlockPicker blocks={NATIVE} picked={draft.picked} onToggle={draft.toggle} />
                <div className="flex flex-col gap-1 pt-2">
                  <h3 className="text-sm font-medium">Apps you already use</h3>
                  <p className="max-w-[62ch] text-pretty text-muted-foreground">{COPY.external}</p>
                </div>
                <BlockPicker
                  dense
                  blocks={EXTERNAL}
                  picked={draft.picked}
                  onToggle={draft.toggle}
                />
              </PageSection>
              <PageSection title="Your agent" note={COPY.agent}>
                <McpSettings instance={instance} onCopied={() => draft.setCopied(true)} />
                <AfterCopy copied={draft.copied} />
              </PageSection>
              <PageSection
                title="Team"
                note="Invite one person now, or work alone for a while. More people can join later."
              >
                <div className="max-w-md">
                  <InviteFields
                    emails={draft.invite}
                    onEmails={draft.setInvite}
                    role={draft.role}
                    onRole={draft.setRole}
                    instance={instance}
                    workspaceName={draft.name}
                  />
                </div>
              </PageSection>
            </div>
          </div>

          {!phone && (
            <aside className="sticky top-12 hidden w-72 shrink-0 flex-col gap-4 rounded-xl border p-4 lg:flex">
              <div className="flex flex-col gap-0.5">
                <span className="text-xs text-muted-foreground">You are creating</span>
                <span
                  className={cn(
                    "truncate text-base font-semibold",
                    !named && "text-muted-foreground",
                  )}
                >
                  {named ? draft.name.trim() : "A workspace without a name"}
                </span>
              </div>
              <dl className="flex flex-col divide-y border-y text-[13px]">
                {facts.map(([label, value]) => (
                  <div
                    key={label}
                    className="flex min-h-9 items-center justify-between gap-3 py-1.5"
                  >
                    <dt className="shrink-0 text-muted-foreground">{label}</dt>
                    <dd className="min-w-0 truncate text-right">{value}</dd>
                  </div>
                ))}
              </dl>
              <Button type="submit" disabled={!named}>
                Create workspace
              </Button>
              {!named && (
                <p className="text-xs text-muted-foreground">Give the workspace a name first.</p>
              )}
            </aside>
          )}
        </div>
      </div>

      <div
        className={cn(
          "flex shrink-0 items-center gap-3 border-t bg-background px-5 py-3",
          !phone && "lg:hidden",
        )}
      >
        <div className="flex min-w-0 flex-1 flex-col leading-tight">
          <span className="truncate text-[13px] font-medium">
            {named ? draft.name.trim() : "No name yet"}
          </span>
          <span className="truncate text-xs text-muted-foreground">
            {draft.picked.length === 0
              ? "No blocks yet"
              : `${String(draft.picked.length)} ${draft.picked.length === 1 ? "block" : "blocks"}`}
            {draft.copied ? ", agent settings copied" : ""}
            {draft.invite.trim() !== "" ? ", 1 invite" : ""}
          </span>
        </div>
        <Button type="submit" disabled={!named}>
          Create workspace
        </Button>
      </div>
    </form>
  );
}

// ---------------------------------------------------------------- agent first

const AGENT_BLOCKS = ["leads", "outreach", "crm", "attio"];

const AGENT_LOG = [
  `Connected as ${AGENT.name}`,
  "Named the workspace Tidewater Labs",
  "Added Leads, Outreach, CRM",
  "Added Attio as an external block",
  "Imported 86 companies",
];

function AgentFlow() {
  const { instance } = useWorkspace();
  const [stage, setStage] = useState<"paste" | "running">("paste");
  const [lines, setLines] = useState(0);
  const done = lines >= AGENT_LOG.length;

  useEffect(() => {
    if (stage !== "running" || done) return;
    const timer = setTimeout(() => setLines((count) => count + 1), lines === 0 ? 2200 : 1100);
    return () => clearTimeout(timer);
  }, [stage, lines, done]);

  const byHand = (
    <Button variant="link" className="h-auto p-0" onClick={() => setTweak("setup", "wizard")}>
      Set it up by hand instead
    </Button>
  );

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex w-full max-w-xl flex-col gap-7 px-5 pt-8 pb-16 sm:pt-14">
        {stage === "paste" ? (
          <>
            <Lead title="Let your agent set it up">
              {COPY.agent} Give it these settings and a first prompt, and it builds the workspace
              while you watch.
            </Lead>
            <ol className="flex flex-col gap-6">
              <li className="flex flex-col gap-2.5">
                <h2 className="text-sm font-medium">1. Paste these settings into your agent</h2>
                <McpSettings instance={instance} />
              </li>
              <li className="flex flex-col gap-2.5">
                <h2 className="text-sm font-medium">2. Give it a first prompt</h2>
                <CodeBlock
                  prose
                  title="A prompt to start from. Change it to fit your company."
                  code={COPY.prompt}
                  copyLabel="Copy prompt"
                />
              </li>
            </ol>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
              <Button
                onClick={() => {
                  setLines(0);
                  setStage("running");
                }}
              >
                I've pasted it
              </Button>
              {byHand}
            </div>
          </>
        ) : (
          <>
            <Lead title={done ? "Your agent set up the workspace" : "Waiting for your agent"}>
              {done
                ? "Everything below was done by your agent, as you. It is all in the workspace's activity too."
                : `Keep this open. What your agent does on ${instance.host} shows up here as it happens.`}
            </Lead>
            <ol
              aria-live="polite"
              className="flex min-h-[13.5rem] flex-col divide-y border-y text-[13px]"
            >
              {AGENT_LOG.slice(0, lines).map((line) => (
                <li
                  key={line}
                  className="flex h-10 animate-in items-center gap-2.5 duration-300 fade-in-0 slide-in-from-bottom-1"
                >
                  <Check className="size-4 shrink-0 text-success" />
                  {line}
                </li>
              ))}
              {!done && (
                <li className="flex h-10 items-center gap-2.5 text-muted-foreground">
                  <Spinner className="size-4 shrink-0" />
                  {lines === 0 ? "Nothing yet. Waiting for it to connect." : "Working"}
                </li>
              )}
            </ol>
            <div className="flex flex-col items-start gap-4">
              <Button disabled={!done} onClick={() => finishSetup(AGENT_BLOCKS)}>
                Open workspace
                <ArrowRight data-icon="inline-end" />
              </Button>
              {!done && (
                <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-muted-foreground">
                  Nothing arriving?
                  <Button variant="link" className="h-auto p-0" onClick={() => setStage("paste")}>
                    Show the settings again
                  </Button>
                  or
                  <Button
                    variant="link"
                    className="h-auto p-0"
                    onClick={() => setTweak("setup", "wizard")}
                  >
                    set it up by hand instead
                  </Button>
                </p>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- templates

type Template = {
  id: string;
  title: string;
  about: string;
  blocks: string[];
  /** Shown instead of marks when the template adds nothing by itself. */
  empty?: string;
};

const TEMPLATES: Template[] = [
  {
    id: "gtm",
    title: "Go-to-market for a solo founder",
    about: "Find prospects, reach out, track deals and book the calls.",
    blocks: ["leads", "outreach", "crm", "booking"],
  },
  {
    id: "agency",
    title: "Agency with clients",
    about: "Client relationships, the work for each of them, meetings and how you do things.",
    blocks: ["crm", "projects", "booking", "knowledge"],
  },
  {
    id: "tools",
    title: "Keep my tools",
    about: "Only the apps you already use, side by side as external blocks.",
    blocks: [],
    empty: "You pick the apps next",
  },
  {
    id: "empty",
    title: "Start empty",
    about: "No blocks. Add them from the catalogue when you need them.",
    blocks: [],
    empty: "Nothing added",
  },
];

function TemplatesFlow() {
  const draft = useSetupDraft();
  const { instance } = useWorkspace();
  const [choice, setChoice] = useState("gtm");
  const [stage, setStage] = useState<"pick" | "apps" | "name" | "done">("pick");
  const template = TEMPLATES.find((entry) => entry.id === choice) ?? (TEMPLATES[0] as Template);
  const blocks = choice === "tools" ? draft.picked : template.blocks;
  const named = draft.name.trim() !== "";
  const prefix = useId();

  const back = (to: typeof stage) => (
    <Button type="button" variant="ghost" onClick={() => setStage(to)}>
      <ArrowLeft data-icon="inline-start" />
      Back
    </Button>
  );

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-7 px-5 pt-8 pb-16 sm:pt-14">
        {stage === "pick" && (
          <>
            <Lead title="What are you setting up?">
              Pick the closest starting point. {COPY.block}
            </Lead>
            <RadioGroup
              value={choice}
              onValueChange={(next) => {
                if (typeof next === "string") setChoice(next);
              }}
              className="grid-cols-1 gap-2 sm:grid-cols-2"
            >
              {TEMPLATES.map((entry) => (
                <FieldLabel key={entry.id} htmlFor={`${prefix}-${entry.id}`}>
                  <Field orientation="horizontal" className="h-full gap-3 p-3.5!">
                    <FieldContent className="gap-1">
                      <FieldTitle>{entry.title}</FieldTitle>
                      <FieldDescription className="text-[13px]">{entry.about}</FieldDescription>
                      <div className="mt-auto flex flex-col gap-1.5 pt-3">
                        <BlockMarks ids={entry.blocks} />
                        <span className="text-xs text-muted-foreground">
                          {entry.empty ??
                            entry.blocks.map((id) => blockOf(id)?.name ?? id).join(", ")}
                        </span>
                      </div>
                    </FieldContent>
                    <RadioGroupItem id={`${prefix}-${entry.id}`} value={entry.id} />
                  </Field>
                </FieldLabel>
              ))}
            </RadioGroup>
            <div className="flex justify-end">
              <Button onClick={() => setStage(choice === "tools" ? "apps" : "name")}>
                Continue
                <ArrowRight data-icon="inline-end" />
              </Button>
            </div>
          </>
        )}

        {stage === "apps" && (
          <>
            <Lead title="Which apps do you use?">{COPY.external}</Lead>
            <BlockPicker dense blocks={EXTERNAL} picked={draft.picked} onToggle={draft.toggle} />
            <div className="flex items-center justify-between gap-2">
              {back("pick")}
              <div className="flex items-center gap-2">
                <Button variant="ghost" onClick={() => setStage("name")}>
                  Skip
                </Button>
                <Button onClick={() => setStage("name")}>
                  Continue
                  <ArrowRight data-icon="inline-end" />
                </Button>
              </div>
            </div>
          </>
        )}

        {stage === "name" && (
          <form
            className="flex flex-col gap-7"
            onSubmit={(event) => {
              event.preventDefault();
              if (named) setStage("done");
            }}
          >
            <Lead title="What is this workspace called?">{COPY.workspace}</Lead>
            <div className="max-w-sm">
              <NameField draft={draft} autoFocus />
            </div>
            <div className="flex items-center gap-3 rounded-lg border px-3.5 py-3">
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="text-[13px] font-medium">{template.title}</span>
                <span className="truncate text-[13px] text-muted-foreground">
                  {blocks.length === 0
                    ? "Starts without blocks"
                    : `Adds ${blocks.map((id) => blockOf(id)?.name ?? id).join(", ")}`}
                </span>
              </div>
              <BlockMarks ids={blocks} className="shrink-0 justify-end" />
            </div>
            <div className="flex items-center justify-between gap-2">
              {back(choice === "tools" ? "apps" : "pick")}
              <Button type="submit" disabled={!named}>
                Create workspace
              </Button>
            </div>
          </form>
        )}

        {stage === "done" && (
          <>
            <div className="flex flex-col gap-3">
              <CircleCheck className="size-6 text-success" />
              <Lead title={`${draft.name.trim()} is ready`}>
                {blocks.length === 0
                  ? "It has no blocks yet. Add the first one from Home."
                  : `It starts with ${blocks.map((id) => blockOf(id)?.name ?? id).join(", ")}.`}{" "}
                The two things below are optional and both live in settings.
              </Lead>
            </div>
            <div className="flex flex-col gap-7">
              <section className="flex flex-col gap-3 border-t pt-6">
                <div className="flex flex-col gap-1">
                  <h2 className="text-sm font-semibold">Connect your own agent</h2>
                  <p className="text-pretty text-muted-foreground">{COPY.agent}</p>
                </div>
                <McpSettings instance={instance} onCopied={() => draft.setCopied(true)} />
              </section>
              <section className="flex flex-col gap-3 border-t pt-6">
                <h2 className="text-sm font-semibold">Invite a teammate</h2>
                <div className="max-w-md">
                  <InviteFields
                    emails={draft.invite}
                    onEmails={draft.setInvite}
                    role={draft.role}
                    onRole={draft.setRole}
                    instance={instance}
                    workspaceName={draft.name}
                  />
                </div>
              </section>
            </div>
            <div className="flex justify-end border-t pt-5">
              <Button onClick={() => finishSetup(blocks)}>
                {draft.invite.trim() === "" ? "Open workspace" : "Invite and open workspace"}
                <ArrowRight data-icon="inline-end" />
              </Button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
