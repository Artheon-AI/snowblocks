import "./artwork.css";

import { iconPaints, type Block } from "./data";
import { useProto } from "./state";
import type { TweakDef } from "./tweaks";

const methods = [
  ["direct", "Drawn in SVG"],
  ["redraw", "From image"],
  ["skill", "Icon Design"],
] as const;
const packs = [
  ["solar", "Solar"],
  ["rune", "Rune"],
  ["phosphor", "Phosphor"],
  ["fluent", "Fluent Emoji"],
  ["openmoji", "OpenMoji"],
] as const;
const designers = ["Astra", "Opus", "Neon"];
export const sources = [
  ...methods.flatMap(([id, method]) =>
    designers.map((name, index) => ({
      id: id + "-" + String(index + 1),
      label: method + " · " + name,
    })),
  ),
  ...packs.map(([id, label]) => ({ id, label })),
];

function choice(id: string, label: string, options: [string, string][]): TweakDef {
  return {
    id,
    label,
    group: "icons",
    options: options.map(([value, name]) => ({ value, label: name })),
  };
}

export const direction = choice("direction", "Direction", [
  ["a", "A · Abstract"],
  ["b", "B · Stencil"],
  ["g", "G · Signs"],
]);
export const treatments = [
  choice("plate", "Background", [
    ["auto", "By style"],
    ["neutral", "Neutral"],
    ["solid", "Solid"],
    ["tint", "Tint"],
    ["white", "White"],
    ["bare", "None"],
  ]),
  choice("paint", "Colour", [
    ["auto", "By style"],
    ["vivid", "Vivid"],
    ["station", "Station"],
    ["mono", "Mono"],
  ]),
  choice("scale", "Mark size", [
    ["normal", "Normal"],
    ["small", "Small"],
    ["large", "Large"],
  ]),
  choice("corners", "Corners", [
    ["default", "Default"],
    ["square", "Tight"],
    ["soft", "Soft"],
    ["round", "Round"],
  ]),
  choice("depth", "Finish", [
    ["raised", "Raised"],
    ["flat", "Flat"],
    ["line", "Outline"],
  ]),
  choice("dense", "Tabs and small rows", [
    ["tile", "Plate"],
    ["mark", "Mark"],
    ["line", "Original"],
  ]),
];

export function noticeFor(id: string) {
  return packs.some(([name]) => name === id) ? "/block-icons/" + id + "/NOTICE.txt" : undefined;
}

export const paints = Object.values(iconPaints);
const originalColours = paints.map((_, i) => String(i)).join("");

export const iconTweaks: TweakDef[] = [
  {
    id: "icons",
    label: "Icon set",
    group: "icons",
    options: [
      ...sources.map(({ id, label }) => ({ value: id, label })),
      { value: "original", label: "Original" },
    ],
  },
  direction,
  ...treatments,
  choice("colours", "Individual colours", [[originalColours, "Default"]]),
];

export function paintOf(id: string, settings: Record<string, string>) {
  const position = Object.keys(iconPaints).indexOf(id);
  const custom = settings.colours?.[position];
  return custom && /^[0-8]$/.test(custom) ? paints[Number(custom)] : iconPaints[id];
}
export function Artwork({
  block,
  settings,
  small = false,
}: {
  block: Block;
  settings: Record<string, string>;
  small?: boolean;
}) {
  const {
    icons = sources[0]?.id,
    direction: style = "a",
    plate = "auto",
    paint = "auto",
    scale,
    corners,
    depth,
    dense,
  } = settings;
  const source = sources.find((s) => s.id === icons) ?? sources[0];
  if (!source || !Object.hasOwn(iconPaints, block.id)) return null;
  const look = style === "b" || style === "g" ? style : "a";
  const src = "/block-icons/" + source.id + "/" + look + "/" + block.id + ".svg";
  const background =
    small && dense === "mark"
      ? "bare"
      : plate === "auto"
        ? style === "b"
          ? "solid"
          : "neutral"
        : plate;
  const ink = paint === "auto" ? (style === "g" ? "mono" : "vivid") : paint;
  return (
    <span
      aria-hidden
      className="block-art"
      data-plate={background}
      data-ink={ink}
      data-scale={scale}
      data-small={small || undefined}
      data-corners={corners}
      data-depth={depth}
      data-c={paintOf(block.id, settings)}
    >
      <span style={{ maskImage: 'url("' + src + '")' }} />
    </span>
  );
}

export function useArtwork(block: Block, small = false) {
  const settings = useProto((s) => s.tweaks);
  if (
    !location.pathname.startsWith("/prototype") ||
    block.kind !== "native" ||
    !Object.hasOwn(iconPaints, block.id) ||
    settings.icons === "original" ||
    (small && settings.dense === "line")
  )
    return null;
  return <Artwork block={block} settings={settings} small={small} />;
}
