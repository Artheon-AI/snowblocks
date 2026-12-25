// PROTOTYPE ONLY. The two windows of Get started. One chooses the native blocks a workspace begins
// with, all of them ticked, and the other the apps its team already uses, none of them ticked.
// Setting up is for everyone, so neither asks who a block is for.
import { Plus } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";

import { appMatches, appOf, appsIn, jobOf, type App } from "../apps";
import { BRIEF, type Block } from "../data";
import { addApp, addBlock, addOwnApp, addressOf, closeOverlay, useBlocks, useDevice } from "../nav";
import { AboutApps } from "../shared/about-apps";
import { glyphIcon } from "../shared/glyphs";
import { AppIcon, BlockIcon } from "../shared/identity";
import type { BlockDetails } from "../state";
import { useTweak } from "../tweaks";
import { Button } from "../ui/button";
import { NATIVE } from "./adding";
import { AddApp, AddOwnApp } from "./block-forms";
import {
  columns,
  GRID,
  NotHere,
  SearchField,
  ShelfWindow,
  TickTile,
  Tile,
  useAppColumns,
  useFind,
  useSmall,
} from "./shelf";
import { completeStep, useStart } from "./start-model";

/** Cancel, and the button that says how much it adds. */
function Foot({
  count,
  thing,
  none,
  onAdd,
  main,
  children,
}: {
  count: number;
  thing: string;
  /** What the button says when nothing is ticked and that is an answer too. */
  none?: string | undefined;
  onAdd: () => void;
  main?: RefObject<HTMLButtonElement | null>;
  children?: ReactNode;
}) {
  return (
    <>
      {children}
      <span className="ml-auto flex gap-2 max-sm:w-full max-sm:*:flex-1">
        <Button variant="outline" onClick={closeOverlay}>
          Cancel
        </Button>
        <Button
          ref={main}
          disabled={count === 0 && none === undefined}
          className="tabular-nums"
          onClick={() => {
            onAdd();
            closeOverlay();
          }}
        >
          {count === 0
            ? (none ?? `Add ${thing}s`)
            : `Add ${String(count)} ${thing}${count === 1 ? "" : "s"}`}
        </Button>
      </span>
    </>
  );
}

// ---------------------------------------------------------------- native blocks

export function ChooseBlocks() {
  const phone = useDevice() === "phone";
  const small = useSmall();
  const words = useTweak("words") === "yes";
  const here = useBlocks();
  // Whoever comes back has left out the rest on purpose.
  const { done } = useStart();
  const [ticked, setTicked] = useState<string[]>(() =>
    done.includes("block") ? [] : NATIVE.map((block) => block.id),
  );
  // Enter takes the full set, which is what most people want.
  const main = useRef<HTMLButtonElement>(null);
  const isHere = (block: Block) => here.some((entry) => entry.id === block.id);
  const chosen = NATIVE.filter((block) => ticked.includes(block.id) && !isHere(block));
  return (
    <ShelfWindow
      title="Choose your blocks"
      about="Untick what you don’t need. You can add it later."
      cell={words ? "words" : "name"}
      cols={3}
      close={closeOverlay}
      initialFocus={main}
      foot={
        <Foot
          main={main}
          count={chosen.length}
          thing="block"
          none={done.includes("block") ? undefined : "Continue without blocks"}
          onAdd={() => {
            for (const block of chosen) addBlock(block.id);
            // Whoever wants none has answered the question too.
            completeStep("block");
          }}
        />
      }
    >
      {/* Beside a small logo, words need the whole width of a phone. */}
      <div className={GRID} style={columns(phone && small && words ? 1 : 3)}>
        {NATIVE.map((block) => {
          const tile = {
            name: block.name,
            icon: <BlockIcon block={block} variant="tile" size="shelf" />,
            words,
            ...(words ? { second: BRIEF[block.id] } : {}),
          };
          const on = ticked.includes(block.id);
          return isHere(block) ? (
            <Tile key={block.id} {...tile} mark="here" />
          ) : (
            <TickTile
              key={block.id}
              {...tile}
              ticked={on}
              data-pick={block.id}
              onTick={() =>
                setTicked((all) => (on ? all.filter((id) => id !== block.id) : [...all, block.id]))
              }
            />
          );
        })}
      </div>
    </ShelfWindow>
  );
}

// ---------------------------------------------------------------- apps

/** An app that is not in the list, waiting for the button like the others. */
type Own = { id: string; details: BlockDetails };

const ownIcon = ({ id, details: { name, hue, glyph } }: Own) => {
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
  return <BlockIcon block={block} variant="tile" size="shelf" />;
};

export function ChooseApps() {
  const apps = appsIn(useTweak("apps"));
  const cols = useAppColumns(apps.length);
  const find = useFind();
  const { typed } = find;
  const here = useBlocks().filter((block) => block.kind === "external" && !block.personal);
  /** By id, with the whole address for an app that asks for one. */
  const [ticked, setTicked] = useState<Record<string, string | undefined>>({});
  /** What was filled in stays, so ticking an app again starts from it. */
  const [addresses, setAddresses] = useState<Record<string, string>>({});
  const [own, setOwn] = useState<Own[]>([]);
  const [asking, setAsking] = useState<App | null>(null);
  const [adding, setAdding] = useState(false);

  const tick = (id: string, address?: string) => setTicked((all) => ({ ...all, [id]: address }));
  const untick = (id: string) => setTicked(({ [id]: _gone, ...rest }) => rest);
  const shown = typed ? apps.filter((app) => appMatches(app, typed)) : apps;
  const names = typed.toLowerCase();
  const shownOwn = own.filter(({ details }) => details.name.toLowerCase().includes(names));
  // Apps added by address in an earlier visit.
  const strays = here.filter(
    (block) => !appOf(block.app) && block.name.toLowerCase().includes(names),
  );
  // It lands at the end of the list, which may be out of sight.
  useEffect(() => {
    if (own.length > 0)
      find.frame.current?.querySelector("[data-pick=own]:last-of-type")?.scrollIntoView();
  }, [own.length, find.frame]);
  const nothing = shown.length + shownOwn.length + strays.length === 0;

  return (
    <ShelfWindow
      title="Add the apps you use"
      about={<AboutApps />}
      cell="app"
      cols={cols}
      tall
      close={closeOverlay}
      frame={find.frame}
      height={find.height}
      search={<SearchField label="Search apps" find={find} />}
      foot={
        <Foot
          count={Object.keys(ticked).length}
          thing="app"
          onAdd={() => {
            for (const app of apps) {
              if (!(app.id in ticked)) continue;
              const address = ticked[app.id];
              addApp(app, { personal: false, ...(address ? { address } : {}) });
            }
            for (const { id, details } of own) if (id in ticked) addOwnApp(details, false);
          }}
        >
          {!nothing && (
            <Button
              variant="ghost"
              onClick={() => setAdding(true)}
              className="-ml-2.5 max-sm:ml-0 max-sm:w-full"
            >
              <Plus data-icon="inline-start" />
              Add your own app
            </Button>
          )}
        </Foot>
      }
    >
      {nothing ? (
        <NotHere typed={typed} onAdd={() => setAdding(true)} />
      ) : (
        <div className={GRID} style={columns(cols)}>
          {shown.map((app) => {
            const tile = {
              name: app.short ?? app.name,
              title: app.name,
              second: jobOf(app.job).name,
              icon: <AppIcon app={app} size="shelf" />,
            };
            const on = app.id in ticked;
            return here.some((block) => block.app === app.id) ? (
              <Tile key={app.id} {...tile} mark="here" />
            ) : (
              <TickTile
                key={app.id}
                {...tile}
                ticked={on}
                data-pick={app.id}
                aria-label={app.name}
                onTick={() => {
                  if (on) untick(app.id);
                  else if (app.ask) setAsking(app);
                  else tick(app.id);
                }}
              />
            );
          })}
          {strays.map((block) => (
            <Tile
              key={block.id}
              name={block.name}
              title={addressOf(block)}
              second="Your own"
              icon={<BlockIcon block={block} variant="tile" size="shelf" />}
              mark="here"
            />
          ))}
          {shownOwn.map((app) => (
            <TickTile
              key={app.id}
              name={app.details.name}
              second="Your own"
              icon={ownIcon(app)}
              ticked={app.id in ticked}
              data-pick="own"
              onTick={() => (app.id in ticked ? untick(app.id) : tick(app.id))}
            />
          ))}
        </div>
      )}
      <p role="status" className="sr-only">
        {`${String(Object.keys(ticked).length)} ticked`}
      </p>
      {asking && (
        <AddApp
          app={asking}
          close={() => setAsking(null)}
          address={addresses[asking.id]}
          save={(address) => {
            tick(asking.id, address);
            setAddresses((all) => ({ ...all, [asking.id]: address }));
          }}
        />
      )}
      {adding && (
        <AddOwnApp
          name={nothing ? typed : ""}
          close={() => setAdding(false)}
          save={(details) => {
            const id = `own-${String(own.length)}`;
            setOwn((all) => [...all, { id, details }]);
            tick(id);
            setAdding(false);
            find.search("");
          }}
        />
      )}
    </ShelfWindow>
  );
}
