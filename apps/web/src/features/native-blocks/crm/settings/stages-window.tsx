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
  /** Its top. With the keyboard on "Done" a phone would begin at the end. */
  const top = useRef<HTMLDivElement>(null);
  return (
    <FormWindow
      title="Stages and reasons"
      isSheet
      finalFocus={finalFocus}
      initialFocus={() =>
        (start && document.querySelector<HTMLElement>(`[data-line="${CSS.escape(start)}"]`)) ||
        top.current
      }
    >
      <div ref={top} tabIndex={-1} className="outline-none">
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
