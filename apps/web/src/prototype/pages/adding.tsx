// PROTOTYPE ONLY. What the plus in the rail offers and what a press on it does. The window around
// it is in add-window.tsx.
import { useMemo, useState, type ReactNode } from "react";

import { appMatches, appOf, appsIn, JOBS, jobOf, type App } from "../apps";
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
  /** "here" is on the rail already. "fresh" was added in this window, so a press undoes it. */
  state: "add" | "here" | "fresh";
  /** It was on the rail when the window opened, so only a catalogue lists it. */
  before: boolean;
  press: () => void;
};

export type Offers = {
  /** Workspace blocks this member took off their rail. */
  off: Offer[];
  /** Native and custom blocks, for whoever may add them. */
  native: Offer[];
  custom: Offer[];
  apps: Offer[];
  find: (query: string) => Offer[];
  /** What was just done, for a screen reader. */
  said: string;
};

const kindOf = (block: Block): string =>
  block.kind === "native"
    ? "Native"
    : block.by
      ? `By ${block.by}`
      : block.personal
        ? "Only you"
        : jobOf(appOf(block.app)?.job ?? "everyday").name;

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
  const ws = useProto((s) => s.ws);
  const scenario = useTweak("scenario");
  /** What was added in this window, and what a press then undoes. */
  const [fresh, setFresh] = useState<Record<string, "added" | "returned">>({});
  // Everything keeps its place while the window is open, whatever is added meanwhile.
  const [atFirst] = useState(() => ({
    on: rail.on.map((block) => block.id),
    off: rail.off.map((block) => block.id),
  }));
  const [said, setSaid] = useState("");

  return useMemo(() => {
    const isOff = (id: string) => rail.off.some((block) => block.id === id);
    const mark = (id: string, name: string, how: "added" | "returned") => {
      setFresh((now) => ({ ...now, [id]: how }));
      setSaid(
        how === "added" && !id.startsWith("my-")
          ? `${name} is on everyone’s rail`
          : `${name} is on your rail`,
      );
    };
    const offer = (
      it: Pick<Offer, "id" | "name" | "about" | "kind" | "icon"> & Partial<Offer>,
      put: () => void,
    ): Offer => {
      const how = fresh[it.id];
      const off = isOff(it.id);
      const here = all.some((block) => block.id === it.id) && !off;
      return {
        short: it.name,
        ...it,
        state: here ? (how ? "fresh" : "here") : "add",
        before: atFirst.on.includes(it.id),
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
    const ofBlock = (block: Block): Offer =>
      offer(
        {
          id: block.id,
          name: block.name,
          short: appOf(block.app)?.short ?? block.name,
          about: BRIEF[block.id] ?? block.external?.host ?? block.about,
          kind: kindOf(block),
          ours: block.kind === "custom",
          icon: <BlockIcon block={block} variant="tile" size="shelf" />,
        },
        () => {
          addBlock(block.id);
          mark(block.id, block.name, "added");
        },
      );
    const ofApp = (app: App): Offer => {
      const mine = all.find((block) => block.app === app.id && block.personal);
      const everyones = all.find((block) => block.app === app.id && !block.personal);
      // Someone's own app and everyone's are two blocks. Whoever has everyone's needs no own.
      const target = personal ? (mine ?? everyones) : everyones;
      return offer(
        {
          id: target?.id ?? (personal ? `my-${app.id}` : app.id),
          name: app.name,
          short: app.short ?? app.name,
          about: app.about,
          kind: jobOf(app.job).name,
          icon: <AppIcon app={app} size="shelf" />,
        },
        () => {
          const add = (id: string) => mark(id, app.name, "added");
          if (app.ask) ask(app, () => add(personal ? `my-${app.id}` : app.id));
          else add(addApp(app, { personal }));
        },
      );
    };
    const mayAdd = (blocks: Block[]) => (manages ? blocks.map(ofBlock) : []);
    const native = mayAdd(NATIVE);
    const custom = mayAdd(customBlocksFor(ws, scenario));
    const known = appsIn(amount);
    return {
      off: atFirst.off.flatMap((id) => {
        const block = all.find((entry) => entry.id === id);
        return block ? [ofBlock(block)] : [];
      }),
      native,
      custom,
      apps: known.map(ofApp),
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
          // What this member has beyond the lists: apps added by address, and for whoever cannot
          // add blocks, those of the workspace.
          ...all
            .filter((block) => !appOf(block.app) && !built.some((it) => it.id === block.id))
            .filter((block) => says(`${block.name} ${block.about}`))
            .map(ofBlock),
          ...known.filter((app) => appMatches(app, query.trim())).map(ofApp),
        ].toSorted((a, b) => rank(a) - rank(b));
      },
      said,
    };
  }, [all, rail, key, entries, amount, ask, fresh, personal, manages, said, atFirst, ws, scenario]);
}

/** One press adds it, and while the window is open a second one undoes that. */
export function OfferTile({ offer, row = false }: { offer: Offer; row?: boolean }) {
  const { id, name, short, about, kind, state } = offer;
  const undo = <span className="underline underline-offset-3">Undo</span>;
  return (
    <Tile
      data-offer={id.replace(/^my-/, "")}
      name={row ? name : short}
      title={name}
      icon={offer.icon}
      mark={state}
      row={row}
      words={row}
      second={
        state === "fresh" ? (
          undo
        ) : row ? (
          <>
            {about}
            {kind !== "Native" && <span className="block text-text-3">{kind}</span>}
          </>
        ) : (
          kind
        )
      }
      aria-label={state === "fresh" ? `Undo adding ${name}` : `Add ${name}. ${about}`}
      onClick={offer.press}
    />
  );
}
