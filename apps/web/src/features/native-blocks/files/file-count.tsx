import { useFilesOf } from "./files-of";

/** How many files are about a record. Nothing while nobody knows, and for none. */
export function FileCount({ id }: { id: string }) {
  const { count } = useFilesOf(id);
  if (!count) return null;
  return (
    <span className="text-xs font-normal text-text-3 tabular-nums">
      {count.toLocaleString("en")}
    </span>
  );
}
