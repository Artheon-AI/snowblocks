// PROTOTYPE ONLY. The pipeline's set-up over the board, where it is needed. Settings has the same.
import { closeOverlay } from "../../../nav";
import { FormWindow } from "../../../shared/form-window";
import { Button } from "../../../ui/button";
import { DialogFooter } from "../../../ui/dialog";
import type { Ask } from "../actions";
import { DealsSettings } from "../deals-settings";

export function PipelineWindow({ ask }: { ask: Ask }) {
  return (
    <FormWindow title="Stages and reasons" close={closeOverlay} onSubmit={closeOverlay}>
      <DealsSettings bare locked={false} start={ask.name} />
      <DialogFooter>
        <Button type="submit">Done</Button>
      </DialogFooter>
    </FormWindow>
  );
}
