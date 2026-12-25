// PROTOTYPE ONLY. The two windows of Get started. One chooses the native blocks a workspace begins
// with, all of them ticked, and the other the apps its team already uses, none of them ticked.
// Setting up is for everyone, so neither asks who a block is for.
import { Plus } from "lucide-react";
import { useRef, useState, type ReactNode, type RefObject } from "react";

import { appMatches, appOf, APPS, jobOf } from "../apps";
import { BRIEF, type Block } from "../data";
import {
  addApp,
  addBlock,
  addOwnApp,
  addressOf,
  asItComes,
  closeOverlay,
  openOverlay,
  useBlocks,
} from "../nav";
import { AboutApps } from "../shared/about-apps";
import { ABOUT_NATIVE } from "../shared/about-blocks";
import { glyphIcon } from "../shared/glyphs";
import { AppIcon, BlockIcon } from "../shared/identity";
import type { BlockDetails } from "../state";
import { Button } from "../ui/button";
import { NATIVE } from "./adding";
import { AddressForm, OwnAppForm } from "./block-forms";
import {
  columns,
  GRID,
  NotHere,
  SearchField,
  ShelfPage,
  ShelfWindow,
  TickTile,
  Tile,
  useAppColumns,
  useBlockColumns,
  useShelf,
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
  const here = useBlocks();
  // Whoever comes back has left out the rest on purpose.
  const { done } = useStart();
  const [ticked, setTicked] = useState<string[]>(() =>
    done.includes("block") ? [] : NATIVE.map((block) => block.id),
  );
  // Enter takes the full set, which is what most people want.
  const main = useRef<HTMLButtonElement>(null);
  const cols = useBlockColumns();
  const isHere = (block: Block) => here.some((entry) => entry.id === block.id);
  const chosen = NATIVE.filter((block) => ticked.includes(block.id) && !isHere(block));
  return (
    <ShelfWindow close={closeOverlay} initialFocus={main}>
      <ShelfPage
        title="Choose your blocks"
        about={
          <>
            {ABOUT_NATIVE}{" "}
            <span className="sm:block">Leave out any you don’t need. You can add them later.</span>
          </>
        }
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
        <div className={GRID} style={columns(cols)}>
          {NATIVE.map((block) => {
            const tile = {
              name: block.name,
              title: `${block.name}: ${BRIEF[block.id] ?? block.about}`,
              icon: <BlockIcon block={block} variant="tile" size="shelf" />,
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
                  setTicked((all) =>
                    on ? all.filter((id) => id !== block.id) : [...all, block.id],
                  )
                }
              />
            );
          })}
        </div>
      </ShelfPage>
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

/** `at` is a form in the window: "own", or "app:<app>" for one whose address differs. */
export function ChooseApps({ at }: { at: string }) {
  const cols = useAppColumns();
  const shelf = useShelf();
  const { typed } = shelf;
  const here = useBlocks().filter((block) => block.kind === "external" && !block.personal);
  /** By id, with the whole address for an app that asks for one. */
  const [ticked, setTicked] = useState<Record<string, string | undefined>>({});
  /** What was filled in stays, so ticking an app again starts from it. */
  const [addresses, setAddresses] = useState<Record<string, string>>({});
  const [own, setOwn] = useState<Own[]>([]);

  const tick = (id: string, address?: string) => setTicked((all) => ({ ...all, [id]: address }));
  const untick = (id: string) => setTicked(({ [id]: _gone, ...rest }) => rest);
  const shown = typed ? APPS.filter((app) => appMatches(app, typed)) : APPS;
  const names = typed.toLowerCase();
  const shownOwn = own.filter(({ details }) => details.name.toLowerCase().includes(names));
  // Apps added by address in an earlier visit.
  const strays = here.filter(
    (block) => !appOf(block.app) && block.name.toLowerCase().includes(names),
  );
  const nothing = shown.length + shownOwn.length + strays.length === 0;

  const show = (what: string, focus: string) => {
    shelf.leave(focus);
    openOverlay(`choose-apps/${what}`);
  };
  const asked = at.startsWith("app:") ? appOf(at.slice("app:".length)) : undefined;
  const back = () => {
    if (!shelf.left() && asked) shelf.leave(`[data-pick="${asked.id}"]`);
    openOverlay("choose-apps");
  };

  let page: ReactNode;
  if (at === "own") {
    page = (
      <OwnAppForm
        key={at}
        name={nothing ? typed : ""}
        submit="Continue"
        back={back}
        done={(details) => {
          const id = `own-${String(own.length)}`;
          setOwn((all) => [...all, { id, details }]);
          tick(id);
          // It stands at the end of the whole list, which is where this leads.
          shelf.search("");
          shelf.lead(`[data-own="${id}"]`);
          back();
        }}
      />
    );
  } else if (asked?.ask && !here.some((block) => block.app === asked.id)) {
    page = (
      <AddressForm
        key={at}
        app={asked}
        address={addresses[asked.id]}
        submit="Continue"
        back={back}
        done={(address) => {
          tick(asked.id, address);
          setAddresses((all) => ({ ...all, [asked.id]: address }));
          back();
        }}
      />
    );
  } else {
    page = (
      <ShelfPage
        key="list"
        shelf={shelf}
        title="Add the apps you use"
        about={<AboutApps />}
        search={<SearchField label="Search apps" shelf={shelf} />}
        foot={
          <Foot
            count={Object.keys(ticked).length}
            thing="app"
            onAdd={() => {
              for (const app of APPS) {
                if (app.id in ticked) addApp(app, false, asItComes(app, ticked[app.id]));
              }
              for (const { id, details } of own) if (id in ticked) addOwnApp(details, false);
            }}
          >
            {!nothing && (
              <Button
                variant="ghost"
                data-add
                onClick={() => show("own", "[data-add]")}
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
          <NotHere
            title={`No app called “${typed}” here`}
            text="Add it yourself. All it takes is its address."
            action={`Add ${typed}`}
            onAdd={() => show("own", "[data-add]")}
          />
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
                    else if (app.ask) show(`app:${app.id}`, `[data-pick="${app.id}"]`);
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
                data-own={app.id}
                onTick={() => (app.id in ticked ? untick(app.id) : tick(app.id))}
              />
            ))}
          </div>
        )}
        <p role="status" className="sr-only">
          {`${String(Object.keys(ticked).length)} ticked`}
        </p>
      </ShelfPage>
    );
  }
  return (
    <ShelfWindow
      tall
      close={closeOverlay}
      frame={shelf.frame}
      height={at ? undefined : shelf.height}
    >
      {page}
    </ShelfWindow>
  );
}
