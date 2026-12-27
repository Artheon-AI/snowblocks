// PROTOTYPE ONLY. Records for one stage of a list, chosen from what the CRM has.
import { useState } from "react";

import { closeOverlay } from "../../../nav";
import { FormWindow } from "../../../shared/form-window";
import { told, type Ask } from "../actions";
import { addToList, KIND_NAME, useCrm } from "../model";
import { PickRecord } from "../pickers";

export function AddToListWindow({ ask }: { ask: Ask }) {
  const data = useCrm();
  const list = ask.list ? data.lists[ask.list] : undefined;
  const [refs, setRefs] = useState<string[]>([]);
  if (!list) return null;
  const { one, many } = KIND_NAME[list.of];
  const stage = list.stages.find((entry) => entry.id === ask.values?.stage);
  const has = new Set(list.entries.map((entry) => entry.ref));
  const fresh = refs.filter((ref) => !has.has(ref));
  const what = `${String(fresh.length)} ${fresh.length === 1 ? one : many}`;
  return (
    <FormWindow
      title={`Add to ${list.name}`}
      {...(stage ? { description: `They start in ${stage.name}.` } : {})}
      submit={fresh.length > 0 ? `Add ${what}` : `Add ${many}`}
      close={closeOverlay}
      onSubmit={() => {
        if (fresh.length === 0) return;
        closeOverlay();
        told(`${what} added to ${list.name}`, addToList(list.id, fresh, stage?.id));
      }}
    >
      <div className="rounded-lg border border-hair p-1">
        <PickRecord kind={list.of} many value={[...has, ...refs]} onPick={setRefs} />
      </div>
    </FormWindow>
  );
}
