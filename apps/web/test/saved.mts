import type { Block, Place } from "./blocks.mts";
import type { Layout } from "./layout.mts";
import { expect } from "./team.mts";

/** What the instance has saved of a workspace now, as this person reads it. */
export const readAll = async (place: Place) =>
  JSON.parse(
    await expect(await place.send("blocks", { workspace: place.context, seen: [] }), 200),
  ) as {
    position: number;
    workspace: { name: string; version: number };
    blocks: Block[];
    layout: Layout;
  };

/** The rail that a list and a layout make, said here once more and not taken from the app. */
export function expectedRail({
  blocks,
  layout,
}: {
  blocks: Block[];
  layout: Pick<Layout, "entries" | "off">;
}) {
  type Entry =
    | { block: string }
    | { folder: { folder_id: string; name: string; blocks: string[] } };
  const left = blocks.map((b) => b.block_id);
  const take = (id: string) => {
    const at = left.indexOf(id);
    if (at >= 0) left.splice(at, 1);
    return at >= 0;
  };
  const rail: { id: string; name: string; inside?: string[] }[] = [];
  const nameOf = (id: string) => blocks.find((b) => b.block_id === id)!.name;
  for (const entry of layout.entries as Entry[])
    if ("block" in entry) {
      if (take(entry.block)) rail.push({ id: entry.block, name: nameOf(entry.block) });
    } else {
      const { folder_id: id, name, blocks: all } = entry.folder;
      const inside = all.filter(take);
      if (inside.length) rail.push({ id, name, inside });
    }
  layout.off.forEach(take);
  rail.push(...left.map((id) => ({ id, name: nameOf(id) })));
  return rail;
}
