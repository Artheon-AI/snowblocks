// PROTOTYPE ONLY. A one-time choice in a peek, and a separate default on the source view.
import { AppWindow, Maximize2, PanelRight, PlusSquare, SlidersHorizontal } from "lucide-react";
import { setViewDefault, switchPeek, tabsMode, useViewDefault } from "../nav";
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
  const tabs = useProto((s) => tabsMode(s) === "workspace");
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
          {tabs && (
            <DropdownMenuItem onClick={() => switchPeek("tab")}>
              <PlusSquare />
              New tab
            </DropdownMenuItem>
          )}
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
