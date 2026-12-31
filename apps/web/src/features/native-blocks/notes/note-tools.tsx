import {
  AtSign,
  Bold,
  Heading,
  Italic,
  Link,
  List,
  ListChecks,
  ListOrdered,
  type LucideIcon,
} from "lucide-react";
import type { RefObject } from "react";

import { Button } from "@/components/ui/button";
import { modifier } from "@/lib/keys";
import { cn } from "@/lib/utils";
import type { Editor, Shown, Tool } from "./editor";

const keyOf = (letter: string) => (modifier() === "⌘" ? `⌘${letter}` : `Ctrl ${letter}`);

function OneTool({
  icon: Icon,
  label,
  keys,
  isOn,
  use,
}: {
  icon: LucideIcon;
  label: string;
  keys?: string;
  isOn?: boolean;
  use?: () => void;
}) {
  const hint = keys ? `${label}  ${keys}` : label;
  return (
    <Button
      variant="tool"
      size="icon-xs"
      aria-label={hint}
      title={hint}
      aria-pressed={isOn}
      disabled={!use}
      // The keyboard has a key for them, or typed signs.
      tabIndex={-1}
      // The cursor stays in the text.
      onMouseDown={(event) => event.preventDefault()}
      onClick={use}
      className={cn(isOn && "bg-(--wash-on) [&_svg]:text-foreground")}
    >
      <Icon />
    </Button>
  );
}

/** What the text can look like. */
export function NoteTools({
  shown,
  editor,
}: {
  shown: Shown | undefined;
  editor: RefObject<Editor | null>;
}) {
  const use = (tool: Tool) => () => editor.current?.use(tool);
  return (
    <div role="toolbar" aria-label="Text" className="flex shrink-0 items-center gap-px">
      <OneTool
        icon={Heading}
        label="Heading"
        isOn={shown?.kind === "heading"}
        use={use("heading")}
      />
      <OneTool icon={Bold} label="Bold" keys={keyOf("B")} isOn={!!shown?.bold} use={use("bold")} />
      <OneTool
        {...{ icon: Italic, label: "Italic", keys: keyOf("I") }}
        isOn={!!shown?.italic}
        use={use("italic")}
      />
      <OneTool icon={List} label="List" isOn={shown?.kind === "bullet"} use={use("bullet")} />
      <OneTool
        {...{ icon: ListOrdered, label: "Numbered list" }}
        isOn={shown?.kind === "number"}
        use={use("number")}
      />
      <OneTool
        {...{ icon: ListChecks, label: "Tick boxes" }}
        isOn={shown?.kind === "tick"}
        use={use("tick")}
      />
      {/* The form for an address is not there yet. */}
      <OneTool icon={Link} label="Link" />
      <OneTool icon={AtSign} label="Mention" keys="@" use={() => editor.current?.at()} />
    </div>
  );
}
