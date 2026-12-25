// PROTOTYPE ONLY. What can be added from the plus and what a press on it does. The window around it
// is in add-window.tsx and the ways to browse the apps are in browse-apps.tsx.
import { Check, Plus } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";

import { cn } from "@/lib/utils";

import { appMatches, appOf, appsIn, JOBS, jobOf, type App, type JobId } from "../apps";
import { BRIEF, CUSTOM_BLOCKS, NATIVE_BLOCKS, type Block } from "../data";
import {
  addApp,
  addBlock,
  removeBlock,
  takeOffRail,
  useBlocks,
  useManages,
  useRailBlocks,
} from "../nav";
import { AppIcon, BlockIcon } from "../shared/identity";
import { returnToRail, useRail } from "../shells/rail-model";
import { useProto } from "../state";
import { useTweak } from "../tweaks";

/** In the order of the jobs, like the apps. */
const NATIVE = JOBS.flatMap((job) => NATIVE_BLOCKS[job.id] ?? []);

/** One thing the plus offers. */
export type Offer = {
  id: string;
  name: string;
  /** What fits under a logo. */
  short: string;
  about: string;
  /** The job it does, in one word. */
  job: string;
  icon: (size: "xs" | "sm" | "md" | "rail") => ReactNode;
  /** "here" is on the rail already. "fresh" was added in this window, so a press undoes it. */
  state: "add" | "here" | "fresh";
  press: () => void;
};

export type Offers = {
  /** Workspace blocks this member took off their rail. */
  off: Offer[];
  /** Native blocks the workspace does not have, for whoever may add them. */
  native: Offer[];
  /** The native block of a job, whether or not it is here. */
  nativeOf: (job: JobId) => Offer | undefined;
  apps: (Offer & { app: App })[];
  find: (query: string) => Offer[];
  /** What was just done, for a screen reader. */
  said: string;
};

const iconOf = (block: Block) =>
  function icon(size: "xs" | "sm" | "md" | "rail") {
    return (
      <BlockIcon
        block={block}
        variant="tile"
        size={size === "xs" ? "sm" : size}
        className={size === "xs" ? "size-5 rounded-(--r-md) [&_svg]:size-3!" : ""}
      />
    );
  };

/**
 * `ask` opens the window for the part of an address that only the customer knows. It gets a way to
 * say that the app was added.
 */
export function useOffers(personal: boolean, ask: (app: App, done: () => void) => void): Offers {
  const manages = useManages();
  const all = useBlocks();
  const rail = useRailBlocks();
  const { key, entries } = useRail();
  const amount = useTweak("apps");
  const removed = useProto((s) => s.removedBlocks[s.ws]);
  /** What was added in this window, and what a press then undoes. */
  const [fresh, setFresh] = useState<Record<string, "added" | "returned">>({});
  // What was off the rail when the window opened keeps its place in the list while it is open.
  const [offAtFirst] = useState(() => rail.off.map((block) => block.id));
  const [nativeAtFirst] = useState(() =>
    [...NATIVE, ...Object.values(CUSTOM_BLOCKS)]
      .filter((block) => !all.some((entry) => entry.id === block.id))
      // One that was built for a workspace can come back, but it is not in a catalogue.
      .filter((block) => block.kind === "native" || removed?.includes(block.id))
      .map((block) => block.id),
  );
  const [said, setSaid] = useState("");

  return useMemo(() => {
    const isOff = (id: string) => rail.off.some((block) => block.id === id);
    const mark = (id: string, name: string, how: "added" | "returned") => {
      setFresh((now) => ({ ...now, [id]: how }));
      setSaid(
        how === "added" && !personal ? `${name} is on everyone’s rail` : `${name} is on your rail`,
      );
    };
    const offer = (
      it: { id: string; name: string; short?: string; about: string; job: string },
      icon: Offer["icon"],
      put: () => void,
    ): Offer => {
      const how = fresh[it.id];
      const off = isOff(it.id);
      const here = all.some((block) => block.id === it.id) && !off;
      return {
        ...it,
        short: it.short ?? it.name,
        icon,
        state: here ? (how ? "fresh" : "here") : "add",
        press: () => {
          if (here && how) {
            if (how === "returned") takeOffRail(it.id);
            else removeBlock(it.id);
            setFresh(({ [it.id]: _undone, ...rest }) => rest);
            setSaid(`${it.name} is off the rail again`);
          } else if (off) {
            returnToRail(key, entries, it.id);
            mark(it.id, it.name, "returned");
          } else if (!here) put();
        },
      };
    };
    const ofBlock = (block: Block, job: string): Offer =>
      offer(
        {
          id: block.id,
          name: block.name,
          about: BRIEF[block.id] ?? block.external?.host ?? block.about.replace(/\.$/, ""),
          job,
        },
        iconOf(block),
        () => {
          addBlock(block.id);
          mark(block.id, block.name, "added");
        },
      );
    const ofApp = (app: App) => ({
      ...offer(
        {
          id: app.id,
          name: app.name,
          ...(app.short ? { short: app.short } : {}),
          about: app.about,
          job: jobOf(app.job).name,
        },
        (size) => <AppIcon app={app} size={size} />,
        () => {
          if (app.ask) ask(app, () => mark(app.id, app.name, "added"));
          else {
            addApp(app, { personal });
            mark(app.id, app.name, "added");
          }
        },
      ),
      app,
    });
    const known = (id: string) =>
      all.find((block) => block.id === id) ?? NATIVE_BLOCKS[id] ?? CUSTOM_BLOCKS[id];
    const listed = (ids: string[], job: string) =>
      ids.flatMap((id) => {
        const block = known(id);
        return block ? [ofBlock(block, job)] : [];
      });
    const apps = appsIn(amount).map(ofApp);
    return {
      off: listed(offAtFirst, "Your rail"),
      native: manages ? listed(nativeAtFirst, "Snowblocks") : [],
      nativeOf: (job) => {
        const block = NATIVE_BLOCKS[job];
        return block && manages ? ofBlock(known(job) ?? block, "Snowblocks") : undefined;
      },
      apps,
      find: (query) => {
        const words = query.toLowerCase().split(/\s+/).filter(Boolean);
        const natives = manages ? NATIVE : [];
        const blocks = [
          ...all.filter((block) => !appOf(block.app)),
          ...natives.filter((block) => !all.some((entry) => entry.id === block.id)),
        ].filter((block) =>
          words.every((word) => `${block.name} ${block.about}`.toLowerCase().includes(word)),
        );
        // A name that starts with what was typed comes first.
        const rank = (it: Offer) => (it.name.toLowerCase().startsWith(words[0] ?? "") ? 0 : 1);
        return [
          ...blocks.map((block) =>
            ofBlock(
              block,
              block.kind === "native" ? "Snowblocks" : block.personal ? "Only you" : "Your team",
            ),
          ),
          ...apps.filter(({ app }) => appMatches(app, query.trim())),
        ].toSorted((a, b) => rank(a) - rank(b));
      },
      said,
    };
  }, [
    all,
    rail,
    key,
    entries,
    amount,
    ask,
    fresh,
    personal,
    manages,
    said,
    offAtFirst,
    nativeAtFirst,
  ]);
}

/** Where an offer stands, at the end of its row. */
export function End({ state, className }: { state: Offer["state"]; className?: string }) {
  if (state === "add") {
    return (
      <Plus
        aria-hidden
        className={cn("size-4 shrink-0 text-icon group-hover/offer:text-foreground", className)}
      />
    );
  }
  return (
    <span className={cn("flex shrink-0 items-center gap-1.5 text-xs text-text-2", className)}>
      {state === "fresh" && (
        <span className="underline underline-offset-3 group-hover/offer:text-foreground">Undo</span>
      )}
      <Check
        aria-hidden
        className={cn("size-4", state === "fresh" ? "text-mark-green" : "text-text-3")}
      />
    </span>
  );
}

/** Whatever shows an offer is one button. What is there already is not one any more. */
export function OfferButton({
  offer,
  className,
  children,
}: {
  offer: Offer;
  className?: string;
  children: ReactNode;
}) {
  const { state, name, about } = offer;
  if (state === "here") {
    return (
      <div className={cn("group/offer", className)} data-offer={offer.id}>
        {children}
        <span className="sr-only">Already here</span>
      </div>
    );
  }
  return (
    <button
      type="button"
      data-offer={offer.id}
      data-can-add
      aria-label={state === "fresh" ? `Undo adding ${name}` : `Add ${name}. ${about}`}
      onClick={offer.press}
      className={cn(
        "group/offer outline-none hover:bg-(--wash-hover) focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring focus-visible:outline-solid active:bg-(--wash-press)",
        className,
      )}
    >
      {children}
    </button>
  );
}
