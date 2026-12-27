import "./artwork.css";

import { iconPaints, type Block } from "./data";

const marks = import.meta.glob<string>("../assets/marks/*.svg", {
  eager: true,
  query: "?url",
  import: "default",
});

export function Sign({ name }: { name: string }) {
  const src = marks[`../assets/marks/${name}.svg`];
  return <span aria-hidden className="sign" style={{ maskImage: `url("${src}")` }} />;
}

export function blockArtwork(block: Block) {
  if (
    !location.pathname.startsWith("/prototype") ||
    block.kind !== "native" ||
    !Object.hasOwn(iconPaints, block.id)
  )
    return null;
  return (
    <span aria-hidden className="block-art" data-c={iconPaints[block.id]}>
      <Sign name={block.id} />
    </span>
  );
}
