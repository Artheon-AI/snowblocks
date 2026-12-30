import { useRef } from "react";

import { FormWindow } from "@/components/form-window";
import { Button } from "@/components/ui/button";
import { PipelineSettings } from "./pipeline";

/** The stages and the reasons over the board, where somebody misses one. Settings have the same. */
export function StagesWindow({
  start,
  close,
  finalFocus,
}: {
  /** The stage from which they came. */
  start: string | undefined;
  close: () => void;
  finalFocus: () => HTMLElement | boolean;
}) {
  const inside = useRef<HTMLDivElement>(null);
  return (
    <FormWindow
      title="Stages and reasons"
      isSheet
      finalFocus={finalFocus}
      initialFocus={() =>
        (start && document.querySelector<HTMLElement>(`[data-line="${CSS.escape(start)}"]`)) ||
        // With the keyboard on something inside, a phone would not begin at the top.
        inside.current?.closest<HTMLElement>("[role=dialog]")
      }
    >
      <div ref={inside}>
        <PipelineSettings bare locked={false} start={start} />
      </div>
      <div className="flex justify-end">
        <Button className="max-sm:h-11 max-sm:flex-1" onClick={close}>
          Done
        </Button>
      </div>
    </FormWindow>
  );
}
