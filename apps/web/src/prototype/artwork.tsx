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
export const fixedIcons = [
  choice("navigation", "Home, Inbox and Settings", ["Filled", "Line"]),
  choice("crmRail", "CRM below Inbox", ["Plain", "Plate"]),
];
export const subjects = [
  choice("leads", "Leads", ["Search", "Funnel", "Magnet", "Binoculars"]),
  choice("automations", "Automations", ["Repeat", "Bolt", "Branch", "Play"]),
  choice("outreach", "Outreach", ["Reply", "Plane", "Mail", "Phone"]),
  choice("content", "Content", ["News", "Pen", "Nib", "Photo"]),
];
export const iconTweaks = [...fixedIcons, ...subjects];

export function Sign({ name }: { name: string }) {
  return (
    <span aria-hidden className="sign" style={{ maskImage: 'url("/marks/' + name + '.svg")' }} />
  );
}

export function Artwork({ id, variant }: { id: string; variant?: string | undefined }) {
  const options = subjects.find((item) => item.id === id)?.options;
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
