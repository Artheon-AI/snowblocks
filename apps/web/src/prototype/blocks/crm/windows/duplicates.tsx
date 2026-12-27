// PROTOTYPE ONLY. Records that look like one and the same, two by two. Somebody merges them or says
// that they are not, and then they do not come back.
import { useState } from "react";

import { closeOverlay } from "../../../nav";
import { FormWindow } from "../../../shared/form-window";
import { Button } from "../../../ui/button";
import { openWindow, told, type Ask } from "../actions";
import { pairKey, pairsIn, type Pair } from "../duplicates";
import { RecordMark } from "../marks";
import { recordIn, setConfig, useCrm, type Rec } from "../model";

export function DuplicatesWindow({ ask }: { ask: Ask }) {
  const data = useCrm();
  const [all, setAll] = useState(20);
  const pairs = pairsIn(data).filter((pair) => !ask.kind || pair.a.kind === ask.kind);
  const about = (rec: Rec) =>
    rec.kind === "person"
      ? [recordIn(data, String(rec.values.company ?? ""))?.name, rec.values.email]
      : [rec.values.domain, rec.values.place];
  const apart = ({ a, b }: Pair) =>
    told(
      `${a.name} and ${b.name === a.name ? "the other one" : b.name} stay two`,
      setConfig("Kept two apart", {
        apart: [...(data.config.all.apart ?? []), pairKey(a.ref, b.ref)],
      }),
    );
  return (
    <FormWindow title="Duplicates" close={closeOverlay}>
      {pairs.length === 0 && <p className="text-text-2">Nothing is here twice.</p>}
      {pairs.length > 0 && (
        <ul className="flex max-h-[64dvh] flex-col gap-(--space-2) overflow-y-auto">
          {pairs.slice(0, all).map((pair) => (
            <li
              key={pairKey(pair.a.ref, pair.b.ref)}
              className="flex flex-col gap-(--space-2) rounded-xl border border-hair-2 p-(--space-3)"
            >
              {[pair.a, pair.b].map((rec) => (
                <div key={rec.ref} className="flex min-w-0 items-center gap-2.5">
                  <RecordMark rec={rec} />
                  <span className="shrink-0 font-medium">{rec.name}</span>
                  <span className="min-w-0 truncate text-text-2">
                    {about(rec).filter(Boolean).join(", ")}
                  </span>
                </div>
              ))}
              <div className="flex items-center gap-1.5">
                <span className="mr-auto text-text-2">{pair.why}</span>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="font-normal"
                  onClick={() => apart(pair)}
                >
                  Not the same
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    openWindow("merge", { refs: [pair.a.ref, pair.b.ref], name: "duplicates" })
                  }
                >
                  Merge
                </Button>
              </div>
            </li>
          ))}
          {pairs.length > all && (
            <li>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="font-normal"
                onClick={() => setAll(all + 40)}
              >
                {pairs.length - all} more
              </Button>
            </li>
          )}
        </ul>
      )}
      <Button type="button" className="self-end" onClick={closeOverlay}>
        Done
      </Button>
    </FormWindow>
  );
}
