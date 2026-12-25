// PROTOTYPE ONLY. The first step of Get started: which native blocks this workspace begins with.
// Every one of them is ticked. The "Choose native blocks" tweak draws the choice as tiles right in
// the page, as a checklist in a window, or as a list of jobs that has room for other apps too.
import { ChevronDown, LayoutGrid, Plus } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";

import { cn } from "@/lib/utils";

import { appsIn, JOBS, type App, type JobId } from "../apps";
import { BRIEF, NATIVE_BLOCKS, type Block } from "../data";
import { addApp, addBlock, addOwnApp, closeOverlay, useBlocks } from "../nav";
import { AboutApps } from "../shared/about-apps";
import { glyphIcon } from "../shared/glyphs";
import { AppIcon, BlockIcon } from "../shared/identity";
import type { BlockDetails } from "../state";
import { useTweak } from "../tweaks";
import { Button } from "../ui/button";
import { Checkbox } from "../ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu";
import { AddApp, AddOwnApp } from "./block-forms";
import { completeStep } from "./start-model";

export const FULL_SET =
  "These nine are the full set Snowblocks builds. Leave out what you don’t need, and add it later with the plus in the rail.";

/** In the order of the jobs, which is the order they land in the rail. */
const NATIVE = JOBS.flatMap((job) => NATIVE_BLOCKS[job.id] ?? []);

const plural = (count: number, thing: string) =>
  `${String(count)} ${thing}${count === 1 ? "" : "s"}`;

function buttonLabel(blocks: number, apps = 0): string {
  if (blocks + apps === 0) return "Continue without blocks";
  if (apps === 0) return `Add ${plural(blocks, "block")}`;
  if (blocks === 0) return `Add ${plural(apps, "app")}`;
  return `Add ${plural(blocks, "block")} and ${plural(apps, "app")}`;
}

/** Which of the blocks that are not here yet are ticked. */
function useTicks() {
  const here = useBlocks();
  const blocks = NATIVE.filter((block) => !here.some((entry) => entry.id === block.id));
  const [left, setLeft] = useState<string[]>([]);
  const chosen = blocks.filter((block) => !left.includes(block.id));
  return {
    blocks,
    chosen,
    ticked: (id: string) => !left.includes(id),
    tick: (id: string, on: boolean) =>
      setLeft((all) => (on ? all.filter((entry) => entry !== id) : [...all, id])),
    add: () => {
      for (const block of chosen) addBlock(block.id);
      // Whoever wants none has answered the question too.
      completeStep("block");
    },
  };
}

// ---------------------------------------------------------------- tiles in the page

export function ChooseInline() {
  const { blocks, chosen, ticked, tick, add } = useTicks();
  return (
    <div className="@container flex flex-col gap-(--space-4)">
      <ul className="grid grid-cols-1 gap-1.5 @md:grid-cols-3 @md:gap-2">
        {blocks.map((block) => (
          <li key={block.id} className="flex">
            <Tile block={block} checked={ticked(block.id)} onChange={(on) => tick(block.id, on)} />
          </li>
        ))}
      </ul>
      <Button className="self-start max-sm:w-full" onClick={add}>
        {buttonLabel(chosen.length)}
      </Button>
    </div>
  );
}

function Tile({
  block,
  checked,
  onChange,
}: {
  block: Block;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label
      className={cn(
        "relative flex w-full cursor-pointer gap-x-3 rounded-xl border p-(--space-2-5) transition-colors @md:flex-col @md:gap-y-(--space-2-5) @md:p-(--space-3)",
        checked ? "border-hair-2 bg-panel hover:border-hair-3" : "border-hair hover:border-hair-2",
      )}
    >
      <BlockIcon
        block={block}
        variant="tile"
        className={cn("transition-opacity", !checked && "opacity-45")}
      />
      <span className={cn("flex min-w-0 flex-1 flex-col", !checked && "text-text-2")}>
        <span className="font-medium">{block.name}</span>
        <span className="text-xs text-pretty text-text-2">{BRIEF[block.id]}</span>
      </span>
      <Checkbox
        checked={checked}
        onCheckedChange={onChange}
        aria-label={block.name}
        className="self-center @md:absolute @md:top-(--space-3) @md:right-(--space-3)"
      />
    </label>
  );
}

// ---------------------------------------------------------------- a window of its own

export function ChooseWindow() {
  // Enter takes the full set, which is what most people want.
  const main = useRef<HTMLButtonElement>(null);
  const { blocks, chosen, ticked, tick, add } = useTicks();
  return (
    <Dialog open onOpenChange={(open) => !open && closeOverlay()}>
      <DialogContent
        initialFocus={main}
        className="flex max-h-[calc(100dvh-1rem)] max-w-[calc(100%-1rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-lg"
      >
        <DialogHeader className="px-(--space-5) pt-(--space-5) pr-12 pb-(--space-3)">
          <DialogTitle>Choose your blocks</DialogTitle>
          <DialogDescription>{FULL_SET}</DialogDescription>
        </DialogHeader>
        <ul className="min-h-0 flex-1 overflow-y-auto border-y border-hair px-(--space-3) py-(--space-1-5)">
          {blocks.map((block) => (
            <li key={block.id}>
              <label className="flex min-h-(--item-h) cursor-pointer items-center gap-3 rounded-lg px-2 hover:bg-(--wash-hover) max-sm:min-h-14">
                <Checkbox
                  checked={ticked(block.id)}
                  onCheckedChange={(on) => tick(block.id, on)}
                  aria-label={block.name}
                />
                <BlockIcon
                  block={block}
                  variant="tile"
                  className={cn("transition-opacity", !ticked(block.id) && "opacity-45")}
                />
                <span className="flex min-w-0 flex-col">
                  <span className={cn("font-medium", !ticked(block.id) && "text-text-2")}>
                    {block.name}
                  </span>
                  <span className="text-xs text-pretty text-text-2">
                    {block.about.replace(/\.$/, "")}
                  </span>
                </span>
              </label>
            </li>
          ))}
        </ul>
        <DialogFooter className="px-(--space-5) py-(--space-3)">
          <Button variant="outline" onClick={closeOverlay}>
            Cancel
          </Button>
          <Button
            ref={main}
            onClick={() => {
              add();
              closeOverlay();
            }}
          >
            {buttonLabel(chosen.length)}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------- one row per job

/** An app someone uses for a job. Nothing is added before the button at the end is pressed. */
type Picked = { id: string; name: string; icon: ReactNode; add: () => void };
type Forms = { job: JobId; app?: App } | null;

const ownIcon = ({ name, hue, glyph }: BlockDetails, id: string) => {
  const icon = glyphIcon(glyph);
  const block: Block = {
    id,
    name,
    kind: "external",
    hue,
    about: "",
    sections: [],
    ...(icon ? { icon } : {}),
  };
  return <BlockIcon block={block} variant="tile" size="sm" />;
};

export function ChooseByJob() {
  const { chosen, ticked, tick, add } = useTicks();
  const here = useBlocks();
  const apps = appsIn(useTweak("apps"));
  const [picked, setPicked] = useState<Partial<Record<JobId, Picked[]>>>({});
  const [form, setForm] = useState<Forms>(null);
  const count = Object.values(picked).reduce((sum, list) => sum + list.length, 0);

  const drop = (job: JobId, id: string) => {
    const rest = (picked[job] ?? []).filter((entry) => entry.id !== id);
    setPicked((all) => ({ ...all, [job]: rest }));
    // With nothing else for the job, ours is the obvious one again.
    if (rest.length === 0) tick(job, true);
  };
  const pick = (job: JobId, entry: Picked) => {
    // "Something else" means instead of ours. Ticking ours again keeps both.
    if ((picked[job] ?? []).length === 0) tick(job, false);
    setPicked((all) => ({ ...all, [job]: [...(all[job] ?? []), entry] }));
  };
  const pickApp = (app: App, address?: string) =>
    pick(app.job, {
      id: app.id,
      name: app.name,
      icon: <AppIcon app={app} size="sm" />,
      add: () => addApp(app, { personal: false, ...(address ? { address } : {}) }),
    });

  return (
    <div className="flex flex-col gap-(--space-4)">
      <ul className="-mx-2 flex flex-col divide-y divide-hair border-y border-hair sm:mx-0">
        {JOBS.map((job) => {
          const block = NATIVE_BLOCKS[job.id];
          const missing = block && !here.some((entry) => entry.id === job.id);
          if (block && !missing) return null;
          const mine = picked[job.id] ?? [];
          const on = ticked(job.id);
          return (
            <li
              key={job.id}
              className="flex min-h-(--item-h) items-center gap-2 px-2 sm:px-1"
              data-job={job.id}
            >
              {block ? (
                <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 self-stretch">
                  <Checkbox
                    checked={on}
                    onCheckedChange={(next) => tick(job.id, next)}
                    aria-label={block.name}
                  />
                  <BlockIcon
                    block={block}
                    variant="tile"
                    size="sm"
                    className={cn("transition-opacity", !on && "opacity-45")}
                  />
                  <span className={cn("truncate font-medium", !on && "text-text-2")}>
                    {block.name}
                  </span>
                </label>
              ) : (
                <span className="flex min-w-0 flex-1 items-center gap-3 sm:pl-7">
                  <span className="grid size-6 shrink-0 place-items-center text-icon max-sm:ml-7">
                    <LayoutGrid className="size-4" aria-hidden />
                  </span>
                  <span className="truncate font-medium">Everyday</span>
                </span>
              )}
              <JobApps
                job={job.id}
                label={block ? "I use something else" : "Choose apps"}
                apps={apps.filter((app) => app.job === job.id)}
                picked={mine}
                onPick={(app) =>
                  mine.some((entry) => entry.id === app.id)
                    ? drop(job.id, app.id)
                    : app.ask
                      ? setForm({ job: job.id, app })
                      : pickApp(app)
                }
                onDrop={(id) => drop(job.id, id)}
                onOwn={() => setForm({ job: job.id })}
              />
            </li>
          );
        })}
      </ul>
      <p className="text-pretty text-text-2">
        <AboutApps />
      </p>
      <Button
        className="self-start max-sm:w-full"
        onClick={() => {
          add();
          for (const list of Object.values(picked)) for (const entry of list) entry.add();
          if (count > 0) completeStep("external");
        }}
      >
        {buttonLabel(chosen.length, count)}
      </Button>
      {form?.app && (
        <AddApp
          app={form.app}
          close={() => setForm(null)}
          save={(address) => form.app && pickApp(form.app, address)}
        />
      )}
      {form && !form.app && (
        <AddOwnApp
          close={() => setForm(null)}
          save={(details) => {
            const id = `own:${details.name}:${details.address}`;
            pick(form.job, {
              id,
              name: details.name,
              icon: ownIcon(details, id),
              add: () => addOwnApp(details, false),
            });
            setForm(null);
          }}
        />
      )}
    </div>
  );
}

function JobApps({
  job,
  label,
  apps,
  picked,
  onPick,
  onDrop,
  onOwn,
}: {
  job: JobId;
  label: string;
  apps: App[];
  picked: Picked[];
  onPick: (app: App) => void;
  onDrop: (id: string) => void;
  onOwn: () => void;
}) {
  const names = picked.map((entry) => entry.name).join(", ");
  const own = picked.filter((entry) => !apps.some((app) => app.id === entry.id));
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            aria-label={
              picked.length > 0
                ? `${names} for ${job}`
                : `${label} for ${job === "crm" ? "CRM" : job}`
            }
            className={cn(
              "-mr-1 max-w-[58%] min-w-0 shrink px-2 font-normal",
              picked.length === 0 && "text-text-2 hover:text-foreground",
            )}
          >
            {picked.length > 0 ? (
              <>
                <span className="flex shrink-0 gap-1">
                  {picked.slice(0, 3).map((entry) => (
                    <span key={entry.id}>{entry.icon}</span>
                  ))}
                </span>
                <span className="truncate font-medium">
                  {picked.length === 1 ? names : `${String(picked.length)} apps`}
                </span>
              </>
            ) : (
              label
            )}
            <ChevronDown data-icon="inline-end" className="size-3.5" />
          </Button>
        }
      />
      <DropdownMenuContent align="end" className="w-[21.5rem] max-w-[calc(100vw-2rem)]">
        <DropdownMenuGroup>
          {apps.map((app) => (
            <DropdownMenuCheckboxItem
              key={app.id}
              checked={picked.some((entry) => entry.id === app.id)}
              onCheckedChange={() => onPick(app)}
              closeOnClick
              className="gap-2.5 py-1.5"
            >
              <AppIcon app={app} size="md" />
              <span className="flex min-w-0 flex-col">
                <span className="truncate font-medium">{app.name}</span>
                <span className="truncate text-xs text-text-2">{app.about}</span>
              </span>
            </DropdownMenuCheckboxItem>
          ))}
          {own.map((entry) => (
            <DropdownMenuCheckboxItem
              key={entry.id}
              checked
              onCheckedChange={() => onDrop(entry.id)}
              closeOnClick
              className="gap-2.5"
            >
              {entry.icon}
              <span className="truncate font-medium">{entry.name}</span>
            </DropdownMenuCheckboxItem>
          ))}
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuItem onClick={onOwn} className="gap-2.5">
            <span className="grid size-8 place-items-center">
              <Plus className="size-4 text-icon" />
            </span>
            Add your own app…
          </DropdownMenuItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
