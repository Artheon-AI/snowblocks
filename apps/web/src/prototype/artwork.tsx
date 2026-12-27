import "./artwork.css";

import { iconPaints, type Block } from "./data";
import { useProto } from "./state";
import type { TweakDef } from "./tweaks";

function choice(id: string, label: string, options: string[]): TweakDef {
  return {
    id,
    label,
    group: "icons",
    options: options.map((name) => ({ value: name.toLowerCase(), label: name })),
  };
}
export const iconTweaks = [
  choice("content", "Content", ["Pen", "Video", "Camera", "Clips"]),
  choice("projects", "Projects", ["Timeline", "Board", "Flag", "Folder"]),
  choice("knowledge", "Knowledge", ["Bulb", "Book", "Brain", "Shelf"]),
];

export function Sign({ name }: { name: string }) {
  return (
    <span aria-hidden className="sign" style={{ maskImage: 'url("/marks/' + name + '.svg")' }} />
  );
}

export function Artwork({ id, variant }: { id: string; variant?: string | undefined }) {
  const options = iconTweaks.find((item) => item.id === id)?.options;
  const alternative = options?.slice(1).find((item) => item.value === variant);
  return (
    <span aria-hidden className="block-art" data-c={iconPaints[id]}>
      <Sign name={alternative ? id + "-" + alternative.value : id} />
    </span>
  );
}

export function useArtwork(block: Block) {
  const variant = useProto((s) => s.tweaks[block.id]);
  if (
    !location.pathname.startsWith("/prototype") ||
    block.kind !== "native" ||
    !Object.hasOwn(iconPaints, block.id)
  )
    return null;
  return <Artwork id={block.id} variant={variant} />;
}
