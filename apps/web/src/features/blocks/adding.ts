import type { components } from "@snowblocks/api-client";
import { useLayoutEffect, useRef, useState } from "react";

import { managesTeam } from "@/lib/roles";
import { without } from "@/sync/edits";
import { broughtBack } from "@/sync/layout";
import type { Block, Details, Problem } from "@/sync/types";
import { answersTo, hasWords, nextName, offered, type App } from "./apps";
import { freePaint, hostOf } from "./catalog";
import type { WorkspaceBlocks } from "./use-blocks";
import { outcomeOf } from "./use-operation";

/** A block as someone wants it, before anyone has it. */
export type Wanted = Pick<Block, "name" | "destination" | "paint" | "glyph" | "app">;

/** One thing in the window. */
export type Offer = {
  id: string;
  /** What it is called, and what of that fits under a logo. */
  name: string;
  short: string;
  picture: Pick<Block, "name" | "app" | "paint" | "glyph">;
  /** "here" can only be looked at. "again" is an app that is here and can be added once more. */
  state: "open" | "here" | "again";
  app?: App;
} & (
  | { state: "here" | "again" }
  /** A block that was taken off the rail and comes back. */
  | { state: "open"; back: string }
  /** Without an address, that has to be asked for first. */
  | { state: "open"; wanted: Omit<Wanted, "destination"> & { destination: string | undefined } }
);

/** What came out of a form, and is in no list. */
type Made = {
  id: string;
  app: App | undefined;
  wanted: Wanted;
  /** What is still as it was suggested. That depends on who gets it, which can change. */
  suggested: { name: boolean; paint: boolean };
};

/** With this many lost answers in a row nobody is there, and asking for the rest can wait. */
const NOBODY = 2;

/** What can be ticked, what is ticked, and adding that. Nothing is sent before `add`. */
export function useAdding({
  list,
  role,
  words,
  setPending,
  close,
}: {
  list: WorkspaceBlocks;
  role: components["schemas"]["Role"];
  /** What is searched for. */
  words: string;
  setPending: (pending: boolean) => void;
  close: () => void;
}) {
  const manages = managesTeam(role);
  const [ticked, setTicked] = useState<string[]>([]);
  /** The address of an app that asks for one. Ticking it again starts from that. */
  const [addresses, setAddresses] = useState<Record<string, string>>({});
  /** In the order they were filled in. */
  const [forms, setForms] = useState<Made[]>([]);
  // Only the Owner and Admins are asked. What they meant for everyone stays that, also when they
  // cannot add it any more.
  const [personal, setPersonal] = useState(!manages);
  /** Why something was not added, or "unknown". */
  const [problems, setProblems] = useState<Record<string, Problem>>({});
  /** What the last press added, while something else is left, and what it did not ask for. */
  const [added, setAdded] = useState<string[]>([]);
  const [skipped, setSkipped] = useState<string[]>([]);
  /** Requests without an answer. Only the same one again can never add something twice. */
  const unanswered = useRef(new Map<string, components["schemas"]["AddBlock"]>());
  /** The list as it is when a request goes out, and nothing once the window is gone. */
  const latest = useRef<WorkspaceBlocks>(undefined);
  useLayoutEffect(() => {
    latest.current = list;
  });
  useLayoutEffect(() => () => (latest.current = undefined), []);

  const { blocks = [], rail } = list;
  /**
   * What a suggestion may come from. One for everyone says nothing about a block that is only this
   * person's.
   */
  const known = (all: Block[] = []) => (personal ? all : all.filter((block) => !block.personal));
  const paint = freePaint(known(blocks));
  const names = known(blocks).map(({ name }) => name);
  names.push(...forms.flatMap((one) => (one.suggested.name ? [] : [one.wanted.name])));
  const made = forms.map(({ suggested, wanted, ...one }) => {
    const name = suggested.name && one.app ? nextName(one.app, names) : wanted.name;
    if (suggested.name) names.push(name);
    return { ...one, wanted: { ...wanted, name, ...(suggested.paint && { paint }) } };
  });
  const isOff = ({ block_id }: Block) => !!rail?.off.includes(block_id);
  const ofBlock = (block: Block): Offer => {
    const { block_id: id, name } = block;
    const { app = null, paint, glyph = null } = block;
    const offer = { id, name, short: name, picture: { name, app, paint, glyph } };
    return isOff(block) ? { ...offer, state: "open", back: id } : { ...offer, state: "here" };
  };
  const ofApp = (app: App): Offer => {
    const { id, name, short = name } = app;
    const picture = { name, app: id, paint: "blue", glyph: "logo" } as const;
    const offer = { id, name, short, picture, app };
    const had = blocks.filter((block) => block.app === id);
    // One without an answer may be what is here. Its own request finds out.
    if (problems[id] !== "unknown" && had[0]) {
      const away = had.every(isOff) && had[0].block_id;
      return away
        ? { ...offer, id: away, state: "open", back: away }
        : { ...offer, state: "again" };
    }
    const destination = app.address ?? addresses[id];
    return { ...offer, state: "open", wanted: { ...picture, destination } };
  };
  const ofMade = ({ id, app, wanted }: (typeof made)[number]): Offer => {
    const { name } = wanted;
    return { id, name, short: name, picture: wanted, state: "open", wanted, ...(app && { app }) };
  };
  const off = (rail?.off ?? []).flatMap((id) => blocks.find((b) => b.block_id === id) ?? []);
  /** Those that are here and stand for no app in the list. */
  const others = blocks.filter((block) => !offered.some(({ id }) => id === block.app));

  const everything = [
    ...off.map(ofBlock),
    ...offered.map(ofApp),
    ...others.map(ofBlock),
    ...made.map(ofMade),
  ];
  // What is off the rail stands in two places, and counts once.
  const chosen = everything.flatMap((offer, at) =>
    offer.state === "open" &&
    ticked.includes(offer.id) &&
    everything.findIndex(({ id }) => id === offer.id) === at
      ? [offer]
      : [],
  );
  const lost = chosen.filter(({ id }) => problems[id] === "unknown");
  /** What was ticked before someone else added it. */
  const already = everything.filter((o) => o.state !== "open" && ticked.includes(o.id));
  /** Whether something is meant for everyone that they may not give to everyone. */
  const forbidden = !personal && !manages && chosen.some((offer) => "wanted" in offer);

  const tick = (id: string) => setTicked((ids) => [...ids.filter((one) => one !== id), id]);
  const untick = (id: string) => setTicked((ids) => ids.filter((one) => one !== id));

  /** Add what is ticked, one after another in the order of the list. */
  async function add() {
    setPending(true);
    setAdded([]);
    setSkipped([]);
    // What has no answer yet stays that until there is one.
    setProblems((all) =>
      Object.fromEntries(
        Object.entries(all).filter(([id, why]) => why === "unknown" || !ticked.includes(id)),
      ),
    );
    already.forEach(({ id }) => untick(id));
    const back = chosen.flatMap((offer) => ("back" in offer ? [offer.back] : []));
    broughtBack(rail?.entries ?? [], back).forEach((act) => list.arrange.act(act));
    back.forEach(untick);
    const asked = chosen.filter((offer) => "wanted" in offer);
    let silent = 0;
    let all = true;
    for (const [at, { id, name, app, wanted: details }] of asked.entries()) {
      const now = latest.current;
      // They went to another workspace, or have no access any more.
      if (!now) break;
      const skip = (from: number) => setSkipped(asked.slice(from).map((offer) => offer.id));
      // They ticked the rest in a workspace that looked otherwise.
      if (now.restored && !list.restored) {
        all = false;
        skip(at);
        break;
      }
      const { destination = "", ...wanted } = details;
      // Nobody has seen the colour under a logo yet.
      const paint = app?.id === id ? freePaint(known(now.blocks)) : wanted.paint;
      const before = unanswered.current.get(id);
      const body = before ?? {
        ...{ workspace: now.context, operation_id: crypto.randomUUID(), seen: now.seen },
        ...{ ...wanted, paint, destination, personal },
      };
      const outcome = await outcomeOf(now.add, body, !!before);
      if (outcome === "unknown") unanswered.current.set(id, body);
      else unanswered.current.delete(id);
      if (typeof outcome === "string") {
        all = false;
        setProblems((before) => ({ ...before, [id]: outcome }));
        // From now on it is what was asked for.
        if (outcome === "unknown")
          setForms((before) =>
            before.map((one) =>
              one.id === id
                ? { ...one, wanted: details as Wanted, suggested: { name: false, paint: false } }
                : one,
            ),
          );
      } else {
        untick(id);
        setProblems((before) => without(before, [id]));
        setForms((before) => before.filter((one) => one.id !== id));
        setAdded((known) => [...known, name]);
      }
      silent = outcome === "unknown" ? silent + 1 : 0;
      // The same would become of the rest.
      const ends: unknown[] = ["forbidden", "unauthorized", "restored"];
      if (silent === NOBODY || ends.includes(outcome)) {
        skip(at + 1);
        break;
      }
    }
    setPending(false);
    if (all && latest.current) close();
  }

  return {
    /** What was taken off the rail. */
    off: off.map(ofBlock),
    /** Everything else that answers to the words. */
    offers: [
      ...offered.filter((app) => answersTo(app, words)).map(ofApp),
      ...others.filter((b) => hasWords(`${b.name} ${hostOf(b)}`, words)).map(ofBlock),
      ...made.filter(({ wanted }) => hasWords(wanted.name, words)).map(ofMade),
    ],
    chosen,
    isTicked: (id: string) => chosen.some((offer) => offer.id === id),
    /** One without an answer may be there, so it stays ticked until that is known. */
    toggle(id: string) {
      if (problems[id] !== "unknown") (ticked.includes(id) ? untick : tick)(id);
    },
    /** Whether an app has to be asked for its address before it is ticked. */
    asks: (offer: Offer) =>
      !!offer.app?.ask &&
      "wanted" in offer &&
      offer.id === offer.app.id &&
      !ticked.includes(offer.id) &&
      problems[offer.id] !== "unknown",
    addresses,
    tickAt(app: App, address: string) {
      setAddresses((known) => ({ ...known, [app.id]: address }));
      tick(app.id);
    },
    /**
     * Tick what someone filled in, and say what it is known by. What they left as the form had it
     * at the start is still a suggestion, also when another one would be made by now.
     */
    tickMade(wanted: Wanted, app: App | undefined, start: Details) {
      const id = crypto.randomUUID();
      const suggested = {
        name: !!app && wanted.name === start.name,
        paint: wanted.paint === start.paint,
      };
      setForms((before) => [...before, { id, app, wanted, suggested }]);
      if (app) untick(app.id);
      tick(id);
      return id;
    },
    /** Every name that is here or waiting, as far as a suggestion may tell. */
    names,
    paint,
    /** What another one of an app starts with. */
    suggestion(app: App) {
      // It stays when they choose later who gets it. So it is never the address of one of their own.
      const first = blocks.find((block) => block.app === app.id && !block.personal);
      const destination = app.address ?? first?.destination ?? "";
      return { name: nextName(app, names), destination, paint };
    },
    manages,
    personal,
    setPersonal,
    forbidden,
    problems,
    lost,
    already,
    added,
    skipped,
    add: () => void add(),
  };
}
export type Adding = ReturnType<typeof useAdding>;
