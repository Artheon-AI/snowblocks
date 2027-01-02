import { useRef } from "react";

import { useUndoLast } from "@/features/records/messages";
import { KeptOptions } from "@/features/records/options/kept-options";
import { useSource } from "@/features/records/source";
import { useUndoKeyIn } from "@/features/records/use-keys";
import { present } from "@/sync/records/columns";
import type { Option } from "@/sync/records/types";
import { useFields } from "@/sync/records/use-records";
import { choiceIn } from "@/sync/records/uses";
import { Block, Locked, NotYet } from "./pipeline";
import { lists } from "./why";

/** A won deal gives this one to its company, whatever it is called. */
const stays = ({ means }: Option) =>
  means === "customer" && (
    <>
      <span className="font-medium">This one stays</span>
      <br />A won deal gives it to its company. You can rename it.
    </>
  );

/** What a company can be to the team. */
export function StatusSettings({ locked }: { locked: boolean }) {
  const { records } = useSource();
  const { fields, failed } = useFields(records, "company");
  const box = useRef<HTMLDivElement>(null);
  const undo = useUndoLast();
  useUndoKeyIn(box, locked ? undefined : undo);
  if (!fields) return <NotYet kind="company" failed={failed} what="the statuses" />;
  return (
    <div ref={box} className="flex flex-col gap-(--space-6)">
      {locked && <Locked />}
      <Block title="Company statuses">
        <KeptOptions
          {...{ locked, stays }}
          words={lists.status}
          label="Company statuses"
          one="Status"
          addLabel="Add a status"
          hasColours
          least={1}
          options={present(choiceIn(fields, { field: "status" })?.options ?? [])}
        />
      </Block>
    </div>
  );
}
