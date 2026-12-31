import { FileText } from "lucide-react";

/** Stands where a file would be shown. The window around it still offers the download. */
export function NoPreview() {
  return (
    <p className="m-auto flex flex-col items-center gap-3 text-text-2">
      <FileText className="size-6 text-icon" aria-hidden />
      There is no preview for this kind of file.
    </p>
  );
}
