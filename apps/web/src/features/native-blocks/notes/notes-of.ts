import { useSource } from "@/features/records/source";
import { useList } from "@/sync/records/use-records";

export const counted = (count: number) => count.toLocaleString("en");

/** The notes about a record, the newest first. */
export function useNotesOf(id: string) {
  const { records } = useSource();
  const where = [{ field: "about", is: "is" as const, value: id }];
  const sort = [{ field: "created_at", descending: true }];
  return useList(records, { kind: "note", where, sort }, true);
}
