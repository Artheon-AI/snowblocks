import { useId, useState } from "react";

import { CopyButton } from "@/components/copy";
import { Segmented } from "@/components/segmented";
import type { useAddresses } from "@/features/address/queries";
import { howTo, kinds, type Kind } from "./commands";

/** The command for the agent someone uses. The agent does the rest, so nothing is sent from here. */
export function ConnectAgent({ addresses }: { addresses: ReturnType<typeof useAddresses> }) {
  const [kind, setKind] = useState<Kind>("claude");
  const { title, code, then } = howTo(kind, addresses);
  return (
    <div className="flex flex-col gap-(--space-3)">
      <fieldset>
        <legend className="sr-only">Agent</legend>
        <Segmented name={useId()} options={kinds} now={kind} set={setKind} />
      </fieldset>
      <div className="overflow-hidden rounded-lg border border-hair bg-(--wash)">
        <div className="flex items-center justify-between gap-2 border-b border-hair py-1 pr-1 pl-(--space-3)">
          <p className="truncate text-xs text-text-2">{title}</p>
          <CopyButton key={kind} text={code} what={kind === "other" ? "address" : "command"} />
        </div>
        {/* Wider than a phone, so the keyboard can move it too. */}
        <pre
          tabIndex={0}
          aria-label={title}
          className="overflow-x-auto p-(--space-3) font-mono text-xs/relaxed select-all focus-visible:outline-2 focus-visible:-outline-offset-2"
        >
          <code>{code}</code>
        </pre>
      </div>
      <p className="text-pretty text-text-2">{then}</p>
    </div>
  );
}
