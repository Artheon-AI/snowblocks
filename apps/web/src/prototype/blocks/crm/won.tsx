// PROTOTYPE ONLY. A deal is won. That deserves a moment: who said yes, what it is worth and how long
// it took, with the two things that come next, undo and a project.
import { FolderPlus, X } from "lucide-react";
import { useEffect, useRef } from "react";
import { toast } from "sonner";

import { findRecord } from "../../data";
import { go, openRecord, useBlocks } from "../../nav";
import { useProto } from "../../state";
import { Button } from "../../ui/button";
import { told } from "./actions";
import { daysSince } from "./dates";
import { statusOf } from "./derive";
import { crm, moveStage, projectOf, recordIn, startProject, undo, useCrm, type Ref } from "./model";
import { moneyInWords } from "./money";
import { euro, ours, price, total } from "./schema";

const days = (count: number) => `${String(count)} ${count === 1 ? "day" : "days"}`;

/** Move deals to Won and say so. */
export function winDeals(refs: Ref[], stage: string): void {
  const before = crm();
  const deals = refs.flatMap((ref) => recordIn(before, ref) ?? []);
  const [first] = deals;
  if (!first) return;
  const company = recordIn(before, String(first.values.company ?? ""));
  const contact = recordIn(
    before,
    Array.isArray(first.values.contacts) ? first.values.contacts[0] : undefined,
  );
  const was = company && statusOf(before, company);
  const commit = moveStage(refs, stage);
  const now = recordIn(crm(), company?.ref);
  const became = deals.length === 1 && was !== "customer" && now?.values.status === "customer";
  const sum = deals.reduce((all, deal) => all + ours(deal.values.value), 0);
  toast.custom(
    (id) => (
      <Won
        title={
          deals.length === 1
            ? `${(company ?? contact ?? first).name} said yes`
            : `${String(deals.length)} deals won`
        }
        worth={sum > 0 ? (deals.length === 1 ? price(first.values.value) : euro(sum)) : undefined}
        words={
          deals.length === 1 && total(first.values.value) > 0
            ? moneyInWords(first.values.value)
            : undefined
        }
        note={
          deals.length === 1
            ? `${daysSince(first.created) > 0 ? `After ${days(daysSince(first.created))}. ` : ""}${became ? `${company?.name ?? ""} is a customer now.` : ""}`
            : undefined
        }
        deal={deals.length === 1 ? first.ref : undefined}
        close={() => toast.dismiss(id)}
        onUndo={() => {
          undo(commit);
          toast.dismiss(id);
        }}
      />
    ),
    {
      id: commit,
      duration: 12_000,
      // The card brings its own surface.
      className: "border-0! bg-transparent! p-0! shadow-none!",
    },
  );
}

/** A tick that draws itself once. */
function DrawnTick() {
  const mark = useRef<SVGSVGElement>(null);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const [ring, tick] = mark.current?.querySelectorAll("path") ?? [];
    ring?.animate(
      [
        { transform: "scale(0.6)", opacity: 0 },
        { transform: "none", opacity: 1 },
      ],
      { duration: 260, easing: "cubic-bezier(0.23, 1, 0.32, 1)", fill: "backwards" },
    );
    tick?.animate([{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], {
      duration: 320,
      delay: 160,
      easing: "cubic-bezier(0.23, 1, 0.32, 1)",
      fill: "backwards",
    });
  }, []);
  return (
    <svg ref={mark} viewBox="0 0 36 36" className="size-9 shrink-0" aria-hidden>
      <path
        d="M18 1a17 17 0 1 1 0 34 17 17 0 0 1 0-34Z"
        className="origin-center fill-mark-green"
      />
      <path
        d="m11 18.5 5 5L25.5 13"
        pathLength={1}
        strokeDasharray={1}
        className="fill-none stroke-background stroke-[2.75]"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function Won({
  title,
  worth,
  words,
  note,
  deal,
  close,
  onUndo,
}: {
  title: string;
  worth?: string | undefined;
  words?: string | undefined;
  note?: string | undefined;
  deal?: Ref | undefined;
  close: () => void;
  onUndo: () => void;
}) {
  return (
    <div
      role="status"
      className="surface-pop relative flex w-(--width) max-w-[calc(100vw-2rem)] gap-(--space-3) rounded-xl p-(--space-4) text-sm"
    >
      <DrawnTick />
      <div className="flex min-w-0 flex-1 flex-col gap-(--space-3)">
        <div className="flex flex-col gap-0.5 pr-6">
          <p className="font-semibold text-pretty">{title}</p>
          {worth && (
            <p className="type-title text-2xl tabular-nums" title={words}>
              {worth}
            </p>
          )}
          {note && <p className="text-pretty text-text-2">{note}</p>}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {deal && <StartProject deal={deal} then={close} />}
          <Button variant="ghost" size="sm" onClick={onUndo}>
            Undo
          </Button>
        </div>
      </div>
      <button
        type="button"
        aria-label="Close"
        onClick={close}
        className="absolute top-2 right-2 grid size-7 place-items-center rounded-md text-icon outline-none hover:bg-(--wash-on) hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
      >
        <X className="size-3.5" />
      </button>
    </div>
  );
}

/** Only where the workspace has Projects. A deal that has its project already opens that one. */
export function StartProject({ deal, then }: { deal: Ref; then?: () => void }) {
  const blocks = useBlocks();
  const ws = useProto((s) => s.ws);
  const rec = recordIn(useCrm(), deal);
  if (!rec || !blocks.some((block) => block.id === "projects")) return null;
  const started = rec.links?.includes(projectOf(rec));
  const project = rec.links?.find((ref) => ref.startsWith("project:") && findRecord(ws, ref));
  return (
    <Button
      data-changes
      variant="outline"
      size="sm"
      onClick={() => {
        then?.();
        if (project) return openRecord(project);
        const commit = started ? undefined : startProject(deal);
        go("b/projects");
        if (commit) told(`${rec.name} has a project`, commit);
      }}
    >
      <FolderPlus data-icon="inline-start" />
      {project || started ? "Open the project" : "Start a project"}
    </Button>
  );
}
