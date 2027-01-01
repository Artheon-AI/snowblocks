import { Download } from "lucide-react";

import { Button } from "@/components/ui/button";
import { NoPreview } from "./no-preview";
import type { Words } from "./words-of";

/** The letters of a text on a sheet, as they are. Nothing in them is read as anything else. */
export function TextSheet({
  words,
  name,
  isSaving,
  save,
}: {
  words: Words | undefined;
  name: string;
  isSaving: boolean;
  save: () => void;
}) {
  if (!words) return <NoPreview />;
  return (
    <div
      role="region"
      aria-label={name}
      tabIndex={0}
      className="min-h-0 flex-1 overflow-y-auto p-(--space-4) -outline-offset-2"
    >
      <div className="surface-card mx-auto min-h-full w-full max-w-xl rounded-sm px-[8%] py-10">
        {words.text ? (
          <pre dir="auto" className="file-text font-mono text-xs">
            {words.text}
          </pre>
        ) : (
          <p className="text-text-2">This file is empty.</p>
        )}
        {words.isCut && (
          <p className="mt-(--space-4) flex flex-wrap items-center justify-between gap-2 border-t border-hair pt-(--space-3) text-text-2">
            <span>The rest is in the file</span>
            <Button
              variant="outline"
              size="sm"
              className="max-sm:h-11"
              focusableWhenDisabled
              disabled={isSaving}
              onClick={save}
            >
              <Download aria-hidden />
              Download
            </Button>
          </p>
        )}
      </div>
    </div>
  );
}
