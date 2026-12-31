import { useSource } from "@/features/records/source";
import { useList } from "@/sync/records/use-records";

/** The files about a record, the newest first. */
export function useFilesOf(id: string) {
  const where = [{ field: "about", is: "is" as const, value: id }];
  const sort = [{ field: "created_at", descending: true }];
  return useList(useSource().records, { kind: "file", where, sort }, true);
}
