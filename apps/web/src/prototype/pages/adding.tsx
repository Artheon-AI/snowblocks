// PROTOTYPE ONLY. What can be added to the rail, and what is ticked in the window around it, which
// is in add-window.tsx. Nothing happens before the window's button is pressed.
import { useMemo, useState, type ReactNode } from "react";

import { appMatches, appOf, APPS, JOBS, type App } from "../apps";
import { BRIEF, customBlocksFor, NATIVE_BLOCKS, type Block } from "../data";
import {
  addApp,
  addBlock,
  addOwnApp,
  addRepository,
  asItComes,
  nameIn,
  putOnRail,
  useBlocks,
  useManages,
  useRailBlocks,
} from "../nav";
import { glyphIcon } from "../shared/glyphs";
import { AppIcon, BlockIcon } from "../shared/identity";
import { saveRail, useRail } from "../shells/rail-model";
import { LOGO, useProto, type BlockDetails } from "../state";
import { useTweak } from "../tweaks";

/** In the order of the jobs, which is the order they land in the rail. */
export const NATIVE = JOBS.flatMap((job) => NATIVE_BLOCKS[job.id] ?? []);

/** One thing that can be ticked. */
export type Offer = {
  id: string;
  name: string;
  /** What fits under a logo. */
  short: string;
  /** What it does, in a few words. */
  about: string;
  /** Who made it, for a custom block. */
  by?: string;
  /** Made by this workspace, and not by the community. */
  ours?: boolean;
  icon: ReactNode;
  /** "here" is on the rail, and nothing more can be done. "again" is an app that can be there twice. */
  state: "open" | "here" | "again";
  /** The app it stands for. */
  app?: App;
  /** The block of the workspace that it brings back to this member's rail. */
  returns?: string;
  add: (personal: boolean) => void;
};

/** A block that is not there yet, to draw it with the picture it will have. */
const drawn = (id: string, { name, hue, glyph }: BlockDetails): Block => {
  const icon = glyphIcon(glyph);
  return {
    id,
    name,
    kind: "external",
    hue,
    about: "",
    sections: [],
    ...(icon ? { icon } : {}),
  };
};

const says = (query: string, text: string) =>
  query
    .toLowerCase()
    .split(/\s+/)
    .every((word) => text.toLowerCase().includes(word));

export function useOffers(query: string) {
  const manages = useManages();
  const all = useBlocks();
  const { off } = useRailBlocks();
  const { key, entries } = useRail();
  const ws = useProto((s) => s.ws);
  const scenario = useTweak("scenario");
  const [ticked, setTicked] = useState<string[]>([]);
  /** The address of an app that asks for one. It stays, so ticking the app again starts from it. */
  const [addresses, setAddresses] = useState<Record<string, string>>({});
  /** What came out of a form and is in no list: another Notion, an own app, a repository. */
  const [apps, setApps] = useState<Offer[]>([]);
  const [repositories, setRepositories] = useState<Offer[]>([]);

  const lists = useMemo(() => {
    const isOff = (id: string) => off.some((block) => block.id === id);
    const ofBlock = (block: Block): Offer => {
      const here = all.some((entry) => entry.id === block.id);
      return {
        id: block.id,
        name: block.name,
        short: block.name,
        about: BRIEF[block.id] ?? block.external?.host ?? block.about,
        ...(block.by ? { by: `By ${block.by}` } : {}),
        ours: block.kind === "custom",
        icon: <BlockIcon block={block} variant="tile" size="shelf" />,
        state: here && !isOff(block.id) ? "here" : "open",
        ...(here ? { returns: block.id } : {}),
        add: () => addBlock(block.id),
      };
    };
    const ofApp = (app: App): Offer => {
      const had = all.filter((block) => block.app === app.id);
      const away = had.every((block) => isOff(block.id)) ? had[0] : undefined;
      return {
        id: away?.id ?? app.id,
        name: app.name,
        short: app.short ?? app.name,
        about: app.about,
        icon: <AppIcon app={app} size="shelf" />,
        state: had.length > 0 && !away ? "again" : "open",
        app,
        ...(away ? { returns: away.id } : {}),
        add: (personal) => addApp(app, personal, asItComes(app, addresses[app.id])),
      };
    };
    const listed = customBlocksFor(ws, scenario);
    // One that came from a repository is this workspace's from then on.
    const fetched = all.filter(
      (block) => block.kind === "custom" && !listed.some((entry) => entry.id === block.id),
    );
    return {
      off: off.map(ofBlock),
      native: manages ? NATIVE.map(ofBlock) : [],
      custom: manages ? [...listed, ...fetched].map(ofBlock) : [],
      apps: APPS.filter((app) => appMatches(app, query)).map(ofApp),
      everyApp: APPS.map(ofApp),
      // Apps by address that are here already.
      own: all.filter((block) => block.kind === "external" && !appOf(block.app)).map(ofBlock),
    };
  }, [all, off, manages, ws, scenario, addresses, query]);

  const fits = (offer: Offer) => !query || says(query, `${offer.name} ${offer.about}`);
  const everything = [
    ...lists.off,
    ...lists.native,
    ...lists.custom,
    ...repositories,
    ...lists.everyApp,
    ...lists.own,
    ...apps,
  ];
  // What is off the rail stands in two places, and counts once.
  const chosen = everything.filter(
    ({ id, state }, at) =>
      state === "open" &&
      ticked.includes(id) &&
      everything.findIndex((entry) => entry.id === id) === at,
  );
  const tick = (id: string) => setTicked((ids) => [...ids.filter((entry) => entry !== id), id]);
  const isApp = ({ id, app }: Offer) =>
    app !== undefined || [...lists.own, ...apps].some((entry) => entry.id === id);

  return {
    off: lists.off,
    native: lists.native,
    custom: [...lists.custom, ...repositories].filter(fits),
    apps: [...lists.apps, ...lists.own.filter(fits), ...apps.filter(fits)],
    addresses,
    /** Names that are waiting to be added. */
    names: apps.map(({ name }) => name),
    count: chosen.length,
    /** What the ticked ones are called together. */
    things: chosen.length > 0 && chosen.every(isApp) ? "app" : "block",
    isTicked: (id: string) => chosen.some((offer) => offer.id === id),
    toggle: (id: string) =>
      ticked.includes(id) ? setTicked((ids) => ids.filter((entry) => entry !== id)) : tick(id),
    tickAt: (app: App, address: string) => {
      setAddresses((known) => ({ ...known, [app.id]: address }));
      tick(app.id);
    },
    /** Ticks an app that was filled in by hand, and says what it is known by. */
    tickOwn: (details: BlockDetails, app?: App): string => {
      const id = `new-${String(apps.length)}`;
      const logo = app && details.glyph === LOGO;
      setApps((known) => [
        ...known,
        {
          id,
          name: details.name,
          short: details.name,
          about: details.address,
          icon: logo ? (
            <AppIcon app={app} size="shelf" />
          ) : (
            <BlockIcon block={drawn(id, details)} variant="tile" size="shelf" />
          ),
          state: "open",
          add: (personal) => (app ? addApp(app, personal, details) : addOwnApp(details, personal)),
        },
      ]);
      tick(id);
      return id;
    },
    tickRepository: (repository: string): string => {
      const id = `new-repository-${String(repositories.length)}`;
      const name = nameIn(repository);
      setRepositories((known) => [
        ...known,
        {
          id,
          name,
          short: name,
          about: repository,
          ours: true,
          icon: (
            <BlockIcon
              block={drawn(id, { name, address: "", hue: 0, glyph: null })}
              variant="tile"
              size="shelf"
            />
          ),
          state: "open",
          add: () => addRepository(repository),
        },
      ]);
      tick(id);
      return id;
    },
    /** Adds what is ticked. All of it lands at the end of the rail. */
    addTicked: (personal: boolean) => {
      const back = chosen.flatMap(({ returns }) => returns ?? []);
      if (back.length > 0) {
        saveRail(key, [...entries, ...back.map((id) => ({ kind: "block" as const, id }))]);
        for (const id of back) putOnRail(id);
      }
      for (const { returns, add } of chosen) if (!returns) add(personal);
      setTicked([]);
      setApps([]);
      setRepositories([]);
    },
  };
}

export type Offers = ReturnType<typeof useOffers>;
