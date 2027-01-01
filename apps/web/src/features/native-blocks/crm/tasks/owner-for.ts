import { useSource } from "@/features/records/source";
import { hasPage } from "@/lib/kinds";
import type { RecordKind } from "@/lib/place";
import { editsRecords } from "@/lib/roles";
import type { Named, RecordData } from "@/sync/records/types";

/** Where a record says who has it, if what is to do for it is theirs. */
const ownerIn: Record<RecordKind, "owner" | undefined> = {
  company: undefined,
  contact: undefined,
  deal: "owner",
};

/**
 * Whose a new task is that would be theirs: whoever adds it, if they left or only look at records.
 * One for nobody stays that.
 */
export function useDoer() {
  const { members, me } = useSource();
  return <Owner extends string | null>(owner: Owner) => {
    if (!owner || !members) return owner;
    const member = members.get(owner);
    return member && editsRecords(member.role) ? owner : me;
  };
}

/**
 * Whose a new task about this is: a next step belongs to whoever has the deal, and any other task to
 * whoever adds it.
 */
export function useOwnerFor() {
  const { records, me } = useSource();
  const doer = useDoer();
  return (about: Named | undefined) => {
    const field = about && hasPage(about.kind) ? ownerIn[about.kind] : undefined;
    if (!field) return me;
    const seen = records.seen(about!.id) as (RecordData & { owner?: string | null }) | undefined;
    const owner = seen?.[field];
    return owner ? doer(owner) : me;
  };
}
