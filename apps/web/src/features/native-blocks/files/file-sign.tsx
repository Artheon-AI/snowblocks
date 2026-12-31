import { FileImage, FileSpreadsheet, FileText } from "lucide-react";

import { cn } from "@/lib/utils";

/** What kind of file it is, as far as its name says so. */
export function FileSign({ name, className }: { name: string; className?: string }) {
  const Icon = /\.(png|jpe?g|gif|webp|svg|avif)$/i.test(name)
    ? FileImage
    : /\.(xlsx?|csv)$/i.test(name)
      ? FileSpreadsheet
      : FileText;
  return <Icon aria-hidden className={cn("size-4 shrink-0 text-icon", className)} />;
}
