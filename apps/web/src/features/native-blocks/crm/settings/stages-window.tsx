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
  const done = useRef<HTMLButtonElement>(null);
  return (
    <FormWindow
      title="Stages and reasons"
      isSheet
      finalFocus={finalFocus}
      initialFocus={() =>
        (start && document.querySelector<HTMLElement>(`[data-line="${CSS.escape(start)}"]`)) ||
        done.current
      }
    >
      <PipelineSettings bare locked={false} start={start} />
      <div className="flex justify-end">
        <Button ref={done} className="max-sm:h-11 max-sm:flex-1" onClick={close}>
          Done
        </Button>
      </div>
    </FormWindow>
  );
}
