import { calledAmong } from "@/components/person";
import { cn } from "@/lib/utils";
import { useRunningJob } from "@/sync/records/use-records";
import { useCounts } from "@/features/records/record-mark";
import { useSource } from "@/features/records/source";
import { namesOf } from "./words";

/** Who is changing many records of this kind right now. Everybody who looks at them reads it. */
export function Changing({ kind, className }: { kind: string; className?: string }) {
  const { records, people, members, me } = useSource();
  const counted = useCounts();
  const job = useRunningJob(records, kind);
  if (!job) return null;
  const member = members?.get(job.account_id);
  const isMine = job.account_id === me;
  const who = isMine ? "You are" : `${member ? calledAmong(people, member, true) : "Somebody"} is`;
  const isTrash = !job.fields.length;
  const all = counted(kind, job.total);
  const far = `${job.done.toLocaleString("en")} of ${all}`;
  return (
    <p
      title={isTrash ? `Deleting: ${far}` : `${far}: ${namesOf(records, job)}`}
      className={cn("min-w-0 truncate", className)}
    >
      {who} {isTrash ? "deleting" : "changing"} {all}
    </p>
  );
}
