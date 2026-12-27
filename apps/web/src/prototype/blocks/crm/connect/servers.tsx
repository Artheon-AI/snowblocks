// PROTOTYPE ONLY. MCP servers: tools that Automations can use. They are no accounts, so they always
// stand apart from those.
import { useState } from "react";
import { toast } from "sonner";

import { useManages } from "../../../nav";
import { List, Nothing, Section } from "../../../pages/settings-parts";
import { FormWindow, Question, TextField } from "../../../shared/form-window";
import { Button } from "../../../ui/button";
import { firstName } from "../marks";
import { MY_ID, newId } from "../model";
import { ConnectionRow, WhoCan } from "./parts";
import { change, connections, useConnections, type Server } from "./store";

const count = (of: number, one: string) => `${String(of)} ${one}${of === 1 ? "" : "s"}`;

export function Servers() {
  const { servers } = useConnections();
  const manages = useManages();
  const [adding, setAdding] = useState(false);
  const [ending, setEnding] = useState<Server>();
  const set = (next: Server[]) => change({ servers: next });
  return (
    <Section
      title="MCP servers"
      {...(manages
        ? {
            action: (
              <Button variant="outline" onClick={() => setAdding(true)}>
                Add a server
              </Button>
            ),
          }
        : {})}
    >
      {servers.length === 0 ? (
        <Nothing>No servers yet. Automations use their tools.</Nothing>
      ) : (
        <List label="MCP servers">
          {servers.map((server) => (
            <ConnectionRow
              key={server.id}
              app={server.app}
              name={server.name}
              state={server.state}
              line={
                <>
                  Connected by {server.by === MY_ID ? "you" : firstName(server.by)}, for{" "}
                  {manages ? (
                    <WhoCan
                      name={server.name}
                      only={server.only}
                      onChange={(only) => {
                        const { only: _before, ...rest } = server;
                        set(
                          connections().servers.map((one) =>
                            one.id === server.id ? { ...rest, ...(only ? { only } : {}) } : one,
                          ),
                        );
                      }}
                    />
                  ) : (
                    (server.only?.map(firstName).join(", ") ?? "everyone")
                  )}
                </>
              }
              below={
                <span className="text-xs text-text-2">
                  {count(server.tools, "tool")}
                  {server.automations > 0
                    ? `, used in ${count(server.automations, "automation")}`
                    : ", in no automation yet"}
                </span>
              }
            >
              {server.state === "lost" && (server.by === MY_ID || manages) && (
                <Button
                  variant="outline"
                  onClick={() => {
                    set(
                      connections().servers.map((one) =>
                        one.id === server.id ? { ...one, state: "works", by: MY_ID } : one,
                      ),
                    );
                    toast(`${server.name} is connected again`);
                  }}
                >
                  Connect again
                </Button>
              )}
              {manages && (
                <Button
                  variant="outline"
                  className="max-sm:flex-none!"
                  onClick={() => setEnding(server)}
                >
                  Disconnect
                </Button>
              )}
            </ConnectionRow>
          ))}
        </List>
      )}
      {adding && <AddServer close={() => setAdding(false)} />}
      {ending && (
        <Question
          title={`Disconnect ${ending.name}?`}
          text={
            ending.automations > 0
              ? `${count(ending.automations, "automation")} that ${ending.automations === 1 ? "uses" : "use"} it will stop.`
              : "No automation uses it."
          }
          action="Disconnect"
          destructive
          close={() => setEnding(undefined)}
          onConfirm={() => {
            set(connections().servers.filter((one) => one.id !== ending.id));
            toast(`${ending.name} is disconnected`);
            setEnding(undefined);
          }}
        />
      )}
    </Section>
  );
}

function AddServer({ close }: { close: () => void }) {
  const [url, setUrl] = useState("");
  const [name, setName] = useState("");
  const [key, setKey] = useState("");
  const [wrong, setWrong] = useState("");
  const parsed = URL.parse(url.trim().includes("://") ? url.trim() : `https://${url.trim()}`);
  const host = parsed?.host.includes(".") ? parsed.host : "";
  const guess = host.split(".").at(-2) ?? "";
  const suggested = guess && `${guess.charAt(0).toUpperCase()}${guess.slice(1)}`;
  return (
    <FormWindow
      title="Add an MCP server"
      submit="Add server"
      close={close}
      onSubmit={() => {
        if (!host) return setWrong("Type the address of the server.");
        change({
          servers: [
            ...connections().servers,
            {
              id: newId("server"),
              app: guess,
              name: name.trim() || suggested,
              url: `https://${host}`,
              by: MY_ID,
              tools: 8,
              automations: 0,
              state: "works",
            },
          ],
        });
        close();
        toast(`${name.trim() || suggested} is connected`, { description: "It brings 8 tools." });
      }}
    >
      <TextField
        label="Address"
        value={url}
        onChange={(next) => {
          setUrl(next);
          setWrong("");
        }}
        placeholder="https://mcp.linear.app"
        autoFocus
        error={wrong}
      />
      <TextField label="Name" value={name} onChange={setName} placeholder={suggested} />
      <TextField
        label="Key"
        type="password"
        value={key}
        onChange={setKey}
        hint="Only if the server asks for one"
      />
    </FormWindow>
  );
}
