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

/** "26.0 MB", and below that whole KB. */
export const sizeOf = (bytes: number) =>
  bytes >= 1e6
    ? `${(bytes / 1e6).toFixed(1)} MB`
    : `${String(Math.max(1, Math.round(bytes / 1e3)))} KB`;
