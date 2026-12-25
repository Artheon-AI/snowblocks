// PROTOTYPE ONLY. Settings, You, Agents: the agents that work here as you, and how to connect one.
// Connecting starts in the agent, so this page only shows its command. What an agent may do without
// asking is a setting of the agent itself, so there is none here.
import { useState } from "react";

import { useWorkspace } from "../nav";
import { Question } from "../shared/form-window";
import { ActorAvatar } from "../shared/identity";
import { useTweak } from "../tweaks";
import { Button } from "../ui/button";
import { CodeBlock, List, ListRow, Nothing, Section, Segmented } from "./settings-parts";
import { AGENT_KINDS, agentCommand } from "./start-model";

type Agent = { id: string; name: string; note: string };
const AGENTS: Agent[] = [
  { id: "claude", name: "Claude Code", note: "Connected 3 Dec 2026, last used 12 minutes ago" },
  { id: "codex", name: "Codex", note: "Connected 18 Dec 2026, last used yesterday" },
];

export function AgentsPage() {
  const first = useTweak("scenario") === "first";
  const [agents, setAgents] = useState(first ? [] : AGENTS);
  const [asked, setAsked] = useState<Agent>();
  return (
    <>
      <Section title="Connected agents">
        {agents.length === 0 ? (
          <Nothing>No agent is connected.</Nothing>
        ) : (
          <List label="Connected agents">
            {agents.map((agent) => (
              <ListRow
                key={agent.id}
                media={<ActorAvatar who={{ type: "agent", name: agent.name }} />}
                title={agent.name}
                note={agent.note}
              >
                <Button
                  variant="outline"
                  aria-label={`Disconnect ${agent.name}`}
                  onClick={() => setAsked(agent)}
                >
                  Disconnect
                </Button>
              </ListRow>
            ))}
          </List>
        )}
      </Section>
      <Section title="Connect an agent" text="It works here as you.">
        <div className="py-(--space-4)">
          <ConnectAgent />
        </div>
      </Section>
      {asked && (
        <Question
          title={`Disconnect ${asked.name}?`}
          text="It can’t read or change anything here until you connect it again."
          action="Disconnect"
          destructive
          close={() => setAsked(undefined)}
          onConfirm={() => {
            setAgents((list) => list.filter((agent) => agent.id !== asked.id));
            setAsked(undefined);
          }}
        />
      )}
    </>
  );
}

/** The command for the agent somebody uses. Settings and Get started show the same. */
export function ConnectAgent({ onCopied }: { onCopied?: () => void }) {
  const { instance } = useWorkspace();
  const [kind, setKind] = useState("claude");
  const { title, code, then } = agentCommand(kind, instance);
  return (
    <div className="flex flex-col gap-(--space-3)">
      <Segmented label="Agent" value={kind} onChange={setKind} options={AGENT_KINDS} />
      <CodeBlock key={kind} title={title} code={code} {...(onCopied ? { onCopied } : {})} />
      <p className="text-pretty text-text-2">{then}</p>
    </div>
  );
}
