import { Leave } from "@/components/landing";
import { continueHere } from "@/lib/focus";

export function Unavailable() {
  return (
    <div role="alert" className="flex flex-col gap-3">
      <h2 ref={continueHere} tabIndex={-1} className="type-title text-xl outline-none">
        Workspace unavailable
      </h2>
      <Leave />
    </div>
  );
}
