import "./artwork.css";

import { iconPaints, type Block } from "./data";
import { useProto } from "./state";
import type { TweakDef } from "./tweaks";

export const projectsIcon = {
  id: "projects",
  label: "Projects",
  group: "icons",
  defaultValue: "kanban",
  options: [
    { value: "kanban", label: "Kanban" },
    { value: "roadmap", label: "Roadmap" },
    { value: "checklist", label: "Checklist" },
    { value: "open", label: "Open folder" },
    { value: "path", label: "Path" },
    { value: "forward", label: "Forward" },
    { value: "timeline", label: "Timeline" },
    { value: "board", label: "Board" },
    { value: "flag", label: "Flag" },
    { value: "folder", label: "Folder" },
  ],
} satisfies TweakDef;

export function Sign({ name }: { name: string }) {
  return (
    <span aria-hidden className="sign" style={{ maskImage: 'url("/marks/' + name + '.svg")' }} />
  );
}

export function Artwork({ id, variant }: { id: string; variant?: string | undefined }) {
  const alternate =
    id === "projects" &&
    variant !== projectsIcon.defaultValue &&
    projectsIcon.options.some((item) => item.value === variant);
  const name = alternate ? "projects-" + variant : id;
  return (
    <span aria-hidden className="block-art" data-c={iconPaints[id]}>
      <Sign name={name} />
    </span>
  );
}

export function useArtwork(block: Block) {
  const variant = useProto((s) => (block.id === "projects" ? s.tweaks.projects : undefined));
  if (
    !location.pathname.startsWith("/prototype") ||
    block.kind !== "native" ||
    !Object.hasOwn(iconPaints, block.id)
  )
    return null;
  return <Artwork id={block.id} variant={variant} />;
}
