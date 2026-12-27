import "./artwork.css";

import { iconPaints, type Block } from "./data";
import { useProto } from "./state";
import type { TweakDef } from "./tweaks";

function study(label: string, names: string[]): TweakDef {
  return {
    id: label.toLowerCase(),
    label,
    group: "icons",
    options: names.map((name) => ({ label: name, value: name.toLowerCase() })),
  };
}

export const iconTweaks = [
  study("Booking", ["Clock", "Calendar", "Confirmed", "Alarm", "Slot", "Ticket"]),
  study("Advertising", ["Broadcast", "Megaphone", "Target", "Click", "Billboard", "Boost"]),
];

export function Sign({ name }: { name: string }) {
  return (
    <span aria-hidden className="sign" style={{ maskImage: 'url("/marks/' + name + '.svg")' }} />
  );
}

export function Artwork({ id, variant }: { id: string; variant?: string | undefined }) {
  const study = iconTweaks.find((item) => item.id === id);
  const alternate = study?.options.find((item, index) => index > 0 && item.value === variant);
  const name = alternate ? id + "-" + alternate.value : id;
  return (
    <span aria-hidden className="block-art" data-c={iconPaints[id]}>
      <Sign name={name} />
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
