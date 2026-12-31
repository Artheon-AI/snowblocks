import { Bot } from "lucide-react";

import { OwnMark } from "@/components/own-mark";
import { calledAmong, PersonPicture, type People } from "@/components/person";
import { cn } from "@/lib/utils";
import type { By } from "@/sync/records/types";
import { useLook } from "./record-mark";
import { useSource } from "./source";

/** The same in plain words, for people who know these. */
export function whoIs(people: People, { person, agent }: By) {
  if (!person) return "Snowblocks";
  const name = calledAmong(people, person);
  return agent ? `${agent} for ${name}` : name;
}
/** An agent is named with the person it works for, and the server by itself has nobody. */
export function Who({ entry: { person, agent } }: { entry: By }) {
  const { people } = useSource();
  if (!person) return <b className="font-medium text-foreground">Snowblocks</b>;
  const name = calledAmong(people, person);
  if (!agent) return <b className="font-medium text-foreground">{name}</b>;
  return (
    <>
      <b className="font-medium text-foreground">{agent}</b> for {name}
    </>
  );
}
/**
 * Whoever did it. A small sign says that it was about tasks or the like, which people do and
 * write, and which have no mark of their own in the sentence.
 */
export function Doer({ entry, kind }: { entry: By; kind: string | undefined }) {
  const { icon: Icon, isBare } = useLook(kind) ?? {};
  if (!Icon || !isBare) return <Face entry={entry} />;
  return (
    <span className="relative size-5 shrink-0">
      <Face entry={entry} />
      <span
        aria-hidden
        className="absolute -right-1.5 -bottom-1 grid size-3.5 place-items-center rounded-full bg-panel text-icon"
      >
        <Icon className="size-2.5" />
      </span>
    </span>
  );
}
/** Their picture, the sign of an agent, or our own where nobody did it. */
export function Face({ entry: { person, agent }, className }: { entry: By; className?: string }) {
  const { members } = useSource();
  if (!person || agent)
    return (
      <span
        aria-hidden
        className={cn(
          "grid size-5 shrink-0 place-items-center rounded-full border border-hair-2 bg-card text-icon",
          className,
        )}
      >
        {person ? <Bot className="size-3" /> : <OwnMark className="size-2.5" />}
      </span>
    );
  const member = [...(members?.values() ?? [])].find(
    ({ username }) => username === person.username,
  );
  return (
    <span aria-hidden className={cn("shrink-0", className)}>
      <PersonPicture person={member ?? person} className="size-5 text-[0.625rem]" />
    </span>
  );
}
