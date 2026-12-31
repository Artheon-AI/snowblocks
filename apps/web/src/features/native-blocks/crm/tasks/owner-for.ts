import { useSource } from "@/features/records/source";
import { hasPage } from "@/lib/kinds";
import type { RecordKind } from "@/lib/place";
import type { Named, RecordData } from "@/sync/records/types";

/** Where a record says who has it, if what is to do for it is theirs. */
const ownerIn: Record<RecordKind, "owner" | undefined> = {
  company: undefined,
  contact: undefined,
  deal: "owner",
};

/**
 * Whose a new task about this is: a next step belongs to whoever has the deal, and any other task to
 * whoever adds it. Nobody can be given one after they left.
 */
export function useOwnerFor() {
  const { records, members, me } = useSource();
  return (about: Named | undefined) => {
    const field = about && hasPage(about.kind) ? ownerIn[about.kind] : undefined;
    if (!field) return me;
    const seen = records.seen(about!.id) as (RecordData & { owner?: string | null }) | undefined;
    const owner = seen?.[field];
    return owner && (!members || members.has(owner)) ? owner : me;
  };
}
