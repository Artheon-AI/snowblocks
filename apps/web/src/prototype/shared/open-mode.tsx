// PROTOTYPE ONLY. A one-time choice in a peek, and a separate default on the source view.
import {
  AppWindow,
  ArrowLeft,
  ArrowRight,
  Maximize2,
  PanelRight,
  PlusSquare,
  SlidersHorizontal,
} from "lucide-react";
import { peekStep, setViewDefault, switchPeek, useViewDefault } from "../nav";
import { useProto, type OpenIn } from "../state";
import { Button } from "../ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu";

const modes = [
  { value: "peek", label: "Side peek", icon: PanelRight },
  { value: "modal", label: "Center peek", icon: AppWindow },
  { value: "page", label: "Full page", icon: Maximize2 },
] as const;

function ModeChoices({ value, change }: { value: OpenIn; change: (mode: OpenIn) => void }) {
  return (
    <DropdownMenuRadioGroup value={value} onValueChange={(next) => change(next as OpenIn)}>
      {modes.map(({ value: id, label, icon: Icon }) => (
        <DropdownMenuRadioItem closeOnClick key={id} value={id}>
          <Icon />
          {label}
        </DropdownMenuRadioItem>
      ))}
    </DropdownMenuRadioGroup>
  );
}

function ViewChoices() {
  const mode = useViewDefault();
  return (
    <DropdownMenuGroup>
      <DropdownMenuLabel>Open records in</DropdownMenuLabel>
      <ModeChoices value={mode} change={setViewDefault} />
    </DropdownMenuGroup>
  );
}

export function ViewDefaultMenu() {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button variant="ghost" size="icon-sm" aria-label="View settings" title="View settings" />
        }
      >
        <SlidersHorizontal />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48">
        <ViewChoices />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function PeekModeMenu() {
  const mode = useProto((s) => s.peekMode);
  const Current = mode === "modal" ? AppWindow : PanelRight;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Switch peek mode"
            title="Switch peek mode"
          />
        }
      >
        <Current />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Switch peek mode</DropdownMenuLabel>
          <ModeChoices value={mode} change={switchPeek} />
          <DropdownMenuItem onClick={() => switchPeek("tab")}>
            <PlusSquare />
            New tab
          </DropdownMenuItem>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>Edit view default</DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="w-48">
            <ViewChoices />
          </DropdownMenuSubContent>
        </DropdownMenuSub>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Back and Forward through the records seen in this peek. Shown once there is somewhere to go. */
export function PeekHistory() {
  const back = useProto((s) => s.peekBack.length > 0);
  const ahead = useProto((s) => s.peekAhead.length > 0);
  if (!back && !ahead) return null;
  return (
    <div className="-ml-1 flex shrink-0 items-center">
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Back to the previous record"
        disabled={!back}
        onClick={() => peekStep(-1)}
        className="text-muted-foreground"
      >
        <ArrowLeft />
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Forward"
        disabled={!ahead}
        onClick={() => peekStep(1)}
        className="text-muted-foreground"
      >
        <ArrowRight />
      </Button>
    </div>
  );
}
