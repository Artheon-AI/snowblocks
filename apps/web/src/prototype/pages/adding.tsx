// PROTOTYPE ONLY. What the plus in the rail offers and what a press on it does. The window around
// it is in add-window.tsx.
import { useMemo, useState, type ReactNode } from "react";

import { appMatches, appOf, APPS, JOBS, jobOf, type App } from "../apps";
import { BRIEF, customBlocksFor, NATIVE_BLOCKS, type Block } from "../data";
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
import { Tile } from "./shelf";

/** In the order of the jobs, which is the order they land in the rail. */
export const NATIVE = JOBS.flatMap((job) => NATIVE_BLOCKS[job.id] ?? []);

/** One thing the plus offers. */
export type Offer = {
  id: string;
  name: string;
  /** What fits under a logo. */
  short: string;
  /** What it does, in a few words. */
  about: string;
  /** What kind of thing it is: a job for an app, a maker for a block. */
  kind: string;
  /** Made by this workspace, and not by the community. */
  ours?: boolean;
  icon: ReactNode;
  /** "here" is on the rail, and nothing more can be done. "again" is an app that can be there twice. */
  state: "add" | "here" | "again";
  press: () => void;
};

/** What was just done in the window, and the way back. */
export type Done = {
  /** Finds its tile, if it has one. */
  id: string;
  text: string;
  /** Missing once it is undone. */
  undo?: () => void;
};

export type Offers = {
  /** Workspace blocks that were off this member's rail when the window opened. */
  off: Offer[];
  /** Native and custom blocks, for whoever may add them. */
  native: Offer[];
  custom: Offer[];
  apps: Offer[];
  find: (query: string) => Offer[];
  done: Done | null;
  /** Says that a form added something. */
  added: (id: string, name: string, personal: boolean) => void;
  forget: () => void;
};

const kindOf = (block: Block): string =>
  block.kind === "native"
    ? "Snowblocks"
    : block.by
      ? `By ${block.by}`
      : block.kind === "external"
        ? jobOf(appOf(block.app)?.job ?? "everyday").name
        : "Custom";

/** `open` shows the form for an app that needs an address, or that this member has already. */
export function useOffers(personal: boolean, open: (app: App) => void): Offers {
  const manages = useManages();
  const all = useBlocks();
  const rail = useRailBlocks();
  const { key, entries } = useRail();
  const ws = useProto((s) => s.ws);
  const scenario = useTweak("scenario");
  // Everything keeps its place while the window is open, whatever is added meanwhile.
  const [offAtFirst] = useState(() => rail.off.map((block) => block.id));
  const [done, setDone] = useState<Done | null>(null);

  return useMemo(() => {
    const isOff = (id: string) => rail.off.some((block) => block.id === id);
    const tell = (id: string, name: string, forEveryone: boolean, undo: () => void) =>
      setDone({
        id,
        text: `${name} is on ${forEveryone ? "everyone’s" : "your"} rail`,
        undo: () => {
          undo();
          setDone({ id, text: `${name} is off the rail again` });
        },
      });
    const added = (id: string, name: string, own: boolean) =>
      tell(id.replace(/^my-/, ""), name, !own, () => removeBlock(id));
    const comeBack = ({ id, name }: Block) => {
      returnToRail(key, entries, id);
      tell(id, name, false, () => takeOffRail(id));
    };
    const ofBlock = (block: Block): Offer => {
      const off = isOff(block.id);
      const here = all.some((entry) => entry.id === block.id);
      return {
        id: block.id,
        name: block.name,
        short: block.name,
        about: BRIEF[block.id] ?? block.external?.host ?? block.about,
        kind: kindOf(block),
        ours: block.kind === "custom",
        icon: <BlockIcon block={block} variant="tile" size="shelf" />,
        state: here && !off ? "here" : "add",
        press: () => {
          if (off) comeBack(block);
          else if (!here) added(addBlock(block.id), block.name, false);
        },
      };
    };
    const ofApp = (app: App): Offer => {
      const had = all.filter((block) => block.app === app.id);
      const away = had.every((block) => isOff(block.id)) ? had[0] : undefined;
      return {
        id: app.id,
        name: app.name,
        short: app.short ?? app.name,
        about: app.about,
        kind: jobOf(app.job).name,
        icon: <AppIcon app={app} size="shelf" />,
        state: had.length > 0 && !away ? "again" : "add",
        press: () => {
          if (away) comeBack(away);
          else if (had.length > 0 || app.ask) open(app);
          else added(addApp(app, personal), app.name, personal);
        },
      };
    };
    const native = manages ? NATIVE.map(ofBlock) : [];
    const listed = customBlocksFor(ws, scenario);
    // One that came from a repository is this workspace's from then on.
    const fetched = all.filter(
      (block) => block.kind === "custom" && !listed.some((entry) => entry.id === block.id),
    );
    const custom = manages ? [...listed, ...fetched].map(ofBlock) : [];
    return {
      off: offAtFirst.flatMap((id) => {
        const block = all.find((entry) => entry.id === id);
        return block ? [ofBlock(block)] : [];
      }),
      native,
      custom,
      apps: APPS.map(ofApp),
      find: (query) => {
        const words = query.toLowerCase().split(/\s+/).filter(Boolean);
        const says = (text: string) => words.every((word) => text.toLowerCase().includes(word));
        const built = [...native, ...custom];
        // A name that starts with what was typed comes first, then one with a word that does.
        const rank = ({ name, short }: Offer) => {
          const at = ` ${name} ${short}`.toLowerCase().indexOf(` ${words[0] ?? ""}`);
          return at === 0 ? 0 : at > 0 ? 1 : 2;
        };
        return [
          ...built.filter((it) => says(`${it.name} ${it.about} ${it.kind}`)),
          // What this member has beyond the lists: apps with an address or a name of their own, and
          // for whoever cannot add blocks, those of the workspace.
          ...all
            .filter((block) => appOf(block.app)?.name !== block.name)
            .filter((block) => !built.some((it) => it.id === block.id))
            .filter((block) => says(`${block.name} ${block.about}`))
            .map(ofBlock),
          ...APPS.filter((app) => appMatches(app, query.trim())).map(ofApp),
        ].toSorted((a, b) => rank(a) - rank(b));
      },
      done,
      added,
      forget: () => setDone(null),
    };
  }, [all, rail, key, entries, open, personal, manages, done, offAtFirst, ws, scenario]);
}

/** One press adds it. A tick says that it is there. */
export function OfferTile({
  offer: { id, name, short, about, kind, icon, state, press },
  row = false,
  loud = false,
}: {
  offer: Offer;
  /** With what it does beside the logo. */
  row?: boolean;
  /** Its plus always shows, in a list where little is left to add. */
  loud?: boolean;
}) {
  return (
    <Tile
      data-offer={id}
      name={row ? name : short}
      title={
        state === "again"
          ? `Add another ${name}`
          : kind === "Snowblocks"
            ? `${name}: ${about}`
            : name
      }
      icon={icon}
      mark={state === "add" && loud ? "offer" : state}
      words={
        row ? (
          <>
            {about}
            <span className="block text-text-3">{kind}</span>
          </>
        ) : undefined
      }
      aria-label={state === "again" ? `Add another ${name}` : `Add ${name}. ${about}`}
      onClick={press}
    />
  );
}
