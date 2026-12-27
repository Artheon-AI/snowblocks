// PROTOTYPE ONLY. The company's own Google app: entered once by an administrator, so that everyone
// can connect their account through it.
import { ArrowUpRight } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { appOf as knownApp } from "../../../apps";
import { closeSettings, useAdministrator, useWorkspace } from "../../../nav";
import { useMembers } from "../../../pages/people";
import {
  CopyButton,
  List,
  ListRow,
  Nothing,
  originOf,
  Section,
  Status,
} from "../../../pages/settings-parts";
import { Question, TextField } from "../../../shared/form-window";
import { AppIcon } from "../../../shared/identity";
import { Button } from "../../../ui/button";
import { openWindow } from "../actions";
import { firstName } from "../marks";
import { MY_ID } from "../model";
import { appOf, removeApp, saveApp, testApp, useConnections, useMailbox, usersOf } from "./store";

const accounts = (count: number) => `${String(count)} ${count === 1 ? "account" : "accounts"}`;

export function GoogleApp() {
  const administrator = useAdministrator();
  const own = useMailbox();
  const [changing, setChanging] = useState(false);
  const there = own !== "unset";
  return (
    <Section title="Google app" {...(there && !changing ? {} : { action: <Guide /> })}>
      {administrator ? (
        there && !changing ? (
          <Works change={() => setChanging(true)} />
        ) : (
          <Enter
            there={there}
            done={() => setChanging(false)}
            {...(there ? { cancel: () => setChanging(false) } : {})}
          />
        )
      ) : (
        <Ask there={there} />
      )}
    </Section>
  );
}

function Guide() {
  return (
    <Button
      variant="link"
      className="px-0"
      onClick={() =>
        toast("The guide opens in your browser", {
          description: "It is not part of this prototype.",
        })
      }
    >
      Open the guide
      <ArrowUpRight data-icon="inline-end" />
    </Button>
  );
}

function Ask({ there }: { there: boolean }) {
  const owner = useMembers().find((member) => member.role === "Owner")?.person;
  return there ? (
    <Nothing>Added by an administrator.</Nothing>
  ) : (
    <Nothing>
      Ask an administrator to add it
      {owner && owner !== MY_ID ? `. Here that is ${firstName(owner)}.` : "."}
    </Nothing>
  );
}

function Works({ change }: { change: () => void }) {
  const all = useConnections();
  const own = useMailbox();
  const [asking, setAsking] = useState(false);
  const known = knownApp("gmail");
  const used = usersOf(all, own);
  return (
    <List>
      <ListRow
        roomy
        media={known && <AppIcon app={known} />}
        title={
          <span className="flex flex-wrap items-baseline gap-x-2.5">
            Client ID and secret
            <Status tone="success" className="font-normal">
              Works
            </Status>
          </span>
        }
        description={
          <span className="flex flex-col">
            <span className="wrap-anywhere">{appOf(all).id}</span>
            <span>{used > 0 ? `Used by ${accounts(used)}` : "No account uses it yet"}</span>
          </span>
        }
      >
        <Button variant="outline" onClick={change}>
          Change
        </Button>
        <Button variant="ghost" onClick={() => setAsking(true)}>
          Remove
        </Button>
      </ListRow>
      {asking && (
        <Question
          title="Remove the Google app?"
          text={
            used > 0
              ? `${accounts(used)} stop working at once. The mail and meetings that are here stay.`
              : "Nobody can connect Google until it is added again."
          }
          action="Remove"
          destructive
          close={() => setAsking(false)}
          onConfirm={() => {
            setAsking(false);
            removeApp();
          }}
        />
      )}
    </List>
  );
}

function Enter({ there, done, cancel }: { there: boolean; done: () => void; cancel?: () => void }) {
  const { instance } = useWorkspace();
  const all = useConnections();
  const [id, setId] = useState(there ? appOf(all).id : "");
  const [secret, setSecret] = useState("");
  const [state, setState] = useState<"still" | "testing">("still");
  const [wrong, setWrong] = useState("");
  const address = `${originOf(instance)}/connect/google`;
  const wrongId = wrong.includes("client ID");
  return (
    <form
      noValidate
      className="flex flex-col gap-(--space-4) py-(--space-4)"
      onSubmit={(event) => {
        event.preventDefault();
        if (state === "testing") return;
        setState("testing");
        setWrong("");
        setTimeout(() => {
          setState("still");
          const answer = testApp(id, secret);
          if (answer) return setWrong(answer);
          saveApp(id, secret);
          toast("The Google app works", {
            description: "Everyone can connect their account now.",
            ...(there
              ? {}
              : {
                  action: {
                    label: "Connect yours",
                    onClick: () => {
                      closeSettings();
                      openWindow("connect");
                    },
                  },
                }),
          });
          done();
        }, 700);
      }}
    >
      <div className="flex flex-col gap-(--space-1-5)">
        <span className="font-medium">Address to give Google</span>
        <div className="flex items-center gap-2 rounded-lg border border-hair bg-(--wash) py-1 pr-1 pl-2.5">
          <code className="min-w-0 flex-1 truncate font-mono text-xs select-all">{address}</code>
          <CopyButton text={address} variant="ghost" />
        </div>
      </div>
      <TextField
        label="Client ID"
        value={id}
        onChange={setId}
        placeholder="….apps.googleusercontent.com"
        error={wrongId && wrong}
      />
      <TextField
        label="Client secret"
        type="password"
        value={secret}
        onChange={setSecret}
        error={!wrongId && wrong}
      />
      <div className="flex justify-end gap-2 max-sm:*:flex-1">
        {cancel && (
          <Button type="button" variant="outline" onClick={cancel}>
            Cancel
          </Button>
        )}
        <Button type="submit" disabled={!id.trim() || !secret.trim() || state === "testing"}>
          {state === "testing" ? "Testing…" : "Test and save"}
        </Button>
      </div>
    </form>
  );
}
