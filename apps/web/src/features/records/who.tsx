import { Bot } from "lucide-react";

import { called, PersonPicture } from "@/components/person";
import { cn } from "@/lib/utils";
import type { Change } from "@/sync/records/types";
import { useSource } from "./source";

/** Whoever did something. An agent did it for a person, and the server by itself has nobody. */
type By = Pick<Change, "person" | "agent">;

/** The same in plain words. */
export const whoIs = ({ person, agent }: By) =>
  !person ? "Snowblocks" : agent ? `${agent} for ${called(person)}` : called(person);
/** An agent is named with the person it works for, and the server by itself has nobody. */
export function Who({ entry: { person, agent } }: { entry: By }) {
  if (!person) return <b className="font-medium text-foreground">Snowblocks</b>;
  if (!agent) return <b className="font-medium text-foreground">{called(person)}</b>;
  return (
    <>
      <b className="font-medium text-foreground">{agent}</b> for {called(person)}
    </>
  );
}
/** Their picture, or the sign of an agent. */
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
        <Bot className="size-3" />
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
