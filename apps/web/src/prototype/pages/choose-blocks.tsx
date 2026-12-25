// PROTOTYPE ONLY. The window of Get started that chooses the native blocks a workspace begins with,
// all of them ticked. The one for apps is in add-window.tsx.
import { useRef, useState } from "react";

import { BRIEF, type Block } from "../data";
import { addBlock, closeOverlay, useBlocks } from "../nav";
import { ABOUT_NATIVE } from "../shared/about-blocks";
import { BlockIcon } from "../shared/identity";
import { NATIVE } from "./adding";
import {
  columns,
  Foot,
  GRID,
  ShelfPage,
  ShelfWindow,
  TickTile,
  Tile,
  useBlockColumns,
} from "./shelf";
import { completeStep, useStart } from "./start-model";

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
    <ShelfWindow holds="few" close={closeOverlay} initialFocus={main}>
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
              closeOverlay();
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
