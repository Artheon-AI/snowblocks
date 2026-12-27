// PROTOTYPE ONLY. A new automation, as far as it shows how connections are chosen: a tool of an app,
// and with which account. The block Automations is designed later.
import { Plus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { closeOverlay } from "../../../nav";
import { FormWindow } from "../../../shared/form-window";
import { AppIcon } from "../../../shared/identity";
import { Button } from "../../../ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "../../../ui/dropdown-menu";
import { Textarea } from "../../../ui/textarea";
import { CAN, TOOLS, type Tool } from "./catalog";
import { RemoveButton } from "./never";
import { AccountSelect } from "./parts";
import { addConnection, useList, type Connection } from "./store";
import { Consent, ConsentWindow, MoreWindow } from "./window";

type Chosen = { tool: string; account?: string | undefined };

export function NewAutomation() {
  const list = useList();
  const [text, setText] = useState("");
  const [chosen, setChosen] = useState<Chosen[]>([
    { tool: "slack", account: list.find((one) => one.app === "slack")?.id },
  ]);
  const [connecting, setConnecting] = useState<Tool>();
  const [asking, setAsking] = useState<{ tool: Tool; one: Connection }>();
  const toolOf = (id: string) => TOOLS.find((tool) => tool.id === id);
  const put = (tool: string, account: string | undefined) =>
    setChosen((all) =>
      all.some((entry) => entry.tool === tool)
        ? all.map((entry) => (entry.tool === tool ? { tool, account } : entry))
        : [...all, { tool, account }],
    );
  const lacks = (tool: Tool, one: Connection | undefined) =>
    !!one && !!tool.can && !one.can?.includes(tool.can);
  const choose = (tool: Tool, one: Connection) => {
    put(tool.id, one.id);
    if (lacks(tool, one)) setAsking({ tool, one });
  };
  const add = (tool: Tool) => {
    // One that can do it already goes first.
    const from = list.filter((one) => one.app === tool.app);
    const one =
      from.find((entry) => !lacks(tool, entry)) ?? (from.length === 1 ? from[0] : undefined);
    put(tool.id, one?.id);
    if (from.length === 0) setConnecting(tool);
  };
  const left = TOOLS.filter((tool) => !chosen.some((entry) => entry.tool === tool.id));
  return (
    <>
      <FormWindow
        title="New automation"
        submit="Create"
        close={closeOverlay}
        onSubmit={() => {
          closeOverlay();
          toast("Automations are designed later", {
            description: "This window shows how one chooses its connections.",
          });
        }}
      >
        <label className="flex flex-col gap-(--space-1-5)">
          <span className="font-medium">What should it do?</span>
          <Textarea
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder="When a deal is won, tell the team and add the contract to our files"
            className="min-h-24"
          />
        </label>
        <section aria-label="Tools" className="flex flex-col gap-(--space-1-5)">
          <h3 className="font-medium">Tools</h3>
          <ul className="divide-y divide-hair rounded-xl border border-hair px-(--space-3)">
            {chosen.map(({ tool: id, account }) => {
              const tool = toolOf(id);
              if (!tool) return null;
              const from = list.filter((one) => one.app === tool.app);
              const value = from.find((one) => one.id === account);
              return (
                <li
                  key={id}
                  className="flex min-h-(--item-h) items-center gap-x-3 gap-y-(--space-2) py-(--space-2) max-sm:flex-wrap"
                >
                  <AppIcon app={tool.logo} size="sm" />
                  <span className="min-w-24 flex-1">{tool.name}</span>
                  {lacks(tool, value) && value && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setAsking({ tool, one: value })}
                    >
                      Allow {CAN[tool.can ?? "mail"].name}
                    </Button>
                  )}
                  <span className="flex min-w-0 items-center gap-1">
                    <AccountSelect
                      label={`Account for ${tool.name}`}
                      from={from}
                      value={value}
                      onChange={(one) => choose(tool, one)}
                      onConnect={() => setConnecting(tool)}
                    />
                    <RemoveButton
                      label={`Remove ${tool.name}`}
                      onClick={() => setChosen((all) => all.filter((entry) => entry.tool !== id))}
                    />
                  </span>
                </li>
              );
            })}
            <li className="-mx-(--space-3)">
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <button
                      type="button"
                      className="flex min-h-(--item-h) w-full items-center gap-3 rounded-b-xl px-(--space-3) text-left text-text-2 hover:bg-(--wash-hover) hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2"
                    />
                  }
                >
                  <span className="grid size-(--mark-sm) place-items-center">
                    <Plus aria-hidden className="size-4 text-icon" />
                  </span>
                  Add a tool
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="max-h-80 min-w-56">
                  {left.map((tool) => (
                    <DropdownMenuItem key={tool.id} onClick={() => add(tool)}>
                      <AppIcon app={tool.logo} size="xs" />
                      {tool.name}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            </li>
          </ul>
        </section>
      </FormWindow>
      {connecting && (
        <ConsentWindow close={() => setConnecting(undefined)}>
          <Consent
            app={connecting.app}
            accounts={connecting.app === "gmail" ? ["sales@tidewater.example"] : ["Tidewater Labs"]}
            wishes={connecting.can ? CAN[connecting.can].wishes : undefined}
            cancel={() => setConnecting(undefined)}
            allow={(name) => {
              const id = addConnection(connecting.app, name, {
                ...(connecting.can ? { can: [connecting.can] } : { tools: 14 }),
              });
              put(connecting.id, id);
              setConnecting(undefined);
            }}
          />
        </ConsentWindow>
      )}
      {asking && asking.tool.can && (
        <MoreWindow
          one={asking.one}
          can={asking.tool.can}
          close={() => setAsking(undefined)}
          done={() => setAsking(undefined)}
        />
      )}
    </>
  );
}
