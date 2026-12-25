// PROTOTYPE ONLY. Settings, Snowblocks instance, Accounts: everybody with an account here, who
// administers the instance, and the links that let somebody set a new password. Administrators have
// the same powers, so each can help the others back in. The last one cannot be removed.
import { MoreHorizontal } from "lucide-react";
import { useState } from "react";

import { PEOPLE } from "../data";
import { useWorkspace } from "../nav";
import { CopyLink, Question, TextField } from "../shared/form-window";
import { Button } from "../ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu";
import { isYou } from "./people";
import { List, ListRow, originOf, Section, SettingsCard } from "./settings-parts";

type Asked = { what: "link" | "appoint" | "dismiss"; id: string };

const inADay = () =>
  new Date(Date.now() + 86_400_000).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });

export function AccountsSection() {
  const { instance } = useWorkspace();
  const people = instance.kind === "local" ? PEOPLE.slice(0, 1) : PEOPLE;
  const [administrators, setAdministrators] = useState(() =>
    people.filter(({ id }) => isYou(id)).map(({ id }) => id),
  );
  /** Until when a link works, by username. */
  const [links, setLinks] = useState<Record<string, string>>({});
  /** The link that was just made. It is nowhere else, and gone with this window. */
  const [made, setMade] = useState<string>();
  const [asked, setAsked] = useState<Asked>();

  const cancelLink = (id: string) => {
    setLinks((now) => Object.fromEntries(Object.entries(now).filter(([who]) => who !== id)));
    setMade((now) => (now === id ? undefined : now));
  };
  const confirm = ({ what, id }: Asked) => {
    if (what === "link") {
      setLinks((list) => ({ ...list, [id]: inADay() }));
      setMade(id);
    } else if (what === "appoint") setAdministrators((list) => [...list, id]);
    else setAdministrators((list) => list.filter((entry) => entry !== id));
    setAsked(undefined);
  };

  return (
    <Section title="Accounts" bare>
      <SettingsCard>
        {made && links[made] && (
          <div className="border-b border-hair py-(--space-3)">
            <CopyLink
              key={links[made]}
              link={`${originOf(instance)}/reset#4Hq8ZbT2mWx6RcK9vN3sLd7J`}
              label={`Link for ${made}`}
              hint="Send it only to them, because whoever has it can set the password. It works once, for 24 hours, and you won’t see it again."
              copied={`Copied. Send it only to ${made}.`}
              done={() => setMade(undefined)}
            />
          </div>
        )}
        <List label="Accounts">
          {people.map(({ id }) => {
            const until = links[id];
            const administers = administrators.includes(id);
            const note = [administers && "Administrator", until && `Link works until ${until}`]
              .filter(Boolean)
              .join(", ");
            // Your own password is changed under You, and the last administrator has to stay.
            const nothing = isYou(id) && administrators.length === 1;
            return (
              <ListRow
                key={id}
                inline
                title={
                  <>
                    {id}
                    {isYou(id) && <span className="font-normal text-text-2">You</span>}
                  </>
                }
                {...(note ? { note } : {})}
              >
                {!nothing && (
                  <DropdownMenu>
                    <DropdownMenuTrigger
                      render={
                        <Button variant="ghost" size="icon-sm" aria-label={`More for ${id}`}>
                          <MoreHorizontal />
                        </Button>
                      }
                    />
                    <DropdownMenuContent align="end" className="w-56">
                      {!isYou(id) && (
                        <DropdownMenuItem onClick={() => setAsked({ what: "link", id })}>
                          {until ? "New password link" : "Make a password link"}
                        </DropdownMenuItem>
                      )}
                      {until && (
                        <DropdownMenuItem onClick={() => cancelLink(id)}>
                          Cancel the link
                        </DropdownMenuItem>
                      )}
                      <DropdownMenuItem
                        onClick={() => setAsked({ what: administers ? "dismiss" : "appoint", id })}
                      >
                        {administers ? "Remove as administrator" : "Make administrator"}
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
              </ListRow>
            );
          })}
        </List>
      </SettingsCard>
      {asked && (
        <AskPassword
          {...questionFor(asked, links[asked.id] !== undefined)}
          close={() => setAsked(undefined)}
          confirm={() => confirm(asked)}
        />
      )}
    </Section>
  );
}

function questionFor({ what, id }: Asked, again: boolean) {
  if (what === "link")
    return {
      title: `Make a password link for ${id}?`,
      text: `They can set a new password with it within 24 hours.${again ? " The earlier link stops working at once." : ""}`,
      action: "Make link",
    };
  if (what === "appoint")
    return {
      title: `Make ${id} an administrator?`,
      text: "They can then update Snowblocks, change its address, help anyone set a new password, and remove you as administrator. Workspaces they aren’t in stay closed to them.",
      action: "Make administrator",
    };
  return {
    title: isYou(id) ? "Stop being an administrator?" : `Remove ${id} as administrator?`,
    text: isYou(id)
      ? "Only another administrator can make you one again. Your account and workspaces stay."
      : "Their account and workspaces stay.",
    action: "Remove",
  };
}

function AskPassword({
  title,
  text,
  action,
  close,
  confirm,
}: {
  title: string;
  text: string;
  action: string;
  close: () => void;
  confirm: () => void;
}) {
  const [password, setPassword] = useState("");
  return (
    <Question
      title={title}
      text={text}
      action={action}
      close={close}
      onConfirm={() => password && confirm()}
    >
      <TextField
        label="Your own password"
        type="password"
        value={password}
        onChange={setPassword}
        autoFocus
      />
    </Question>
  );
}
