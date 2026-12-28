import { called, PersonPicture } from "@/components/person";
import type { Change } from "@/sync/records/types";
import { useSource } from "./source";

/** An agent is named with the person it works for, and the server by itself has nobody. */
export function Who({ entry: { person, agent } }: { entry: Change }) {
  if (!person) return <b className="font-medium text-foreground">Snowblocks</b>;
  if (!agent) return <b className="font-medium text-foreground">{called(person)}</b>;
  return (
    <>
      <b className="font-medium text-foreground">{agent}</b> for {called(person)}
    </>
  );
}
/** Their picture. */
export function Face({ entry: { person } }: { entry: Change }) {
  const { members } = useSource();
  if (!person)
    return <span aria-hidden className="size-5 shrink-0 rounded-full bg-(--wash-press)" />;
  const member = [...(members?.values() ?? [])].find(
    ({ username }) => username === person.username,
  );
  return (
    <span aria-hidden className="shrink-0">
      <PersonPicture person={member ?? person} className="size-5 text-[0.625rem]" />
    </span>
  );
}
