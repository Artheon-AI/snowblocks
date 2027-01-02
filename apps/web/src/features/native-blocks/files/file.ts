import type { RecordData } from "@/sync/records/types";

/** What the record of a file says. Its content is somewhere else. */
export type FileRecord = RecordData & {
  size: number;
  /** What its content is, as the server found out. A name can say anything. */
  media_type: string;
  created_at: string;
  added_by?: string;
  added_with?: string;
};

const [kilo, mega] = [1024, 1024 * 1024];
/** "26.0 MB", and below that whole KB. The command line says the same, by the same examples. */
export function sizeOf(bytes: number) {
  const whole = Math.floor((bytes + kilo / 2) / kilo);
  if (whole < 1024) return `${String(Math.max(whole, bytes ? 1 : 0))} KB`;
  const tenths = Math.max(10, Math.floor((bytes * 10 + mega / 2) / mega));
  return `${(tenths / 10).toFixed(1)} MB`;
}
/** What is a little too large must not read as if it were not. */
export const sizeAbove = (bytes: number) =>
  `${(Math.ceil((bytes * 10) / mega) / 10).toFixed(1)} MB`;
