// PROTOTYPE ONLY. Connecting Google from start to end in one window: Google asks (simulated), then
// you choose what colleagues see, and the mailbox is read for the first time.
import { Calendar, Check, Lock, Mail, Send } from "lucide-react";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";

import { cn } from "@/lib/utils";

import { closeOverlay, go } from "../../../nav";
import { Button } from "../../../ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../../../ui/dialog";
import { Input } from "../../../ui/input";
import { Progress } from "../../../ui/progress";
import { RadioGroup, RadioGroupItem } from "../../../ui/radio-group";
import type { Ask } from "../actions";
import { MemberMark } from "../marks";
import { MY_ID, newId } from "../model";
import { MY_ADDRESS, RemoveButton, Uses, WhoCan } from "./parts";
import {
  change,
  connectAgain,
  connected,
  connections,
  endReading,
  readAddress,
  startReading,
  useConnections,
  type Reading,
  type Share,
  type Use,
} from "./store";

type Step = "google" | "sees" | "reading" | "shared";

export function ConnectWindow({ ask }: { ask: Ask }) {
  const { reading } = useConnections();
  const shared = ask.name === "shared";
  const again = ask.name === "again";
  const [step, setStep] = useState<Step>(reading ? "reading" : "google");
  const [address, setAddress] = useState(MY_ADDRESS);
  const close = () => {
    // Allowed and closed in the middle: what was chosen so far counts, and the reading starts.
    if (step === "sees") startReading();
    if (reading?.finished) endReading();
    closeOverlay();
  };
  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <DialogContent
        showCloseButton={step !== "google"}
        className="max-h-[calc(100dvh-1rem)] max-w-[calc(100%-1rem)] overflow-y-auto sm:max-w-lg"
      >
        {step === "google" ? (
          <Google
            addresses={
              shared ? ["hello@tidewater.example", "sales@tidewater.example"] : [MY_ADDRESS]
            }
            again={again}
            cancel={closeOverlay}
            allow={(chosen) => {
              setAddress(chosen);
              if (again) {
                connectAgain();
                closeOverlay();
              } else if (shared) setStep("shared");
              else {
                connected();
                setStep("sees");
              }
            }}
          />
        ) : step === "sees" ? (
          <Sees
            next={() => {
              startReading();
              setStep("reading");
            }}
          />
        ) : step === "shared" ? (
          <NewShared address={address} />
        ) : (
          <FirstReading reading={reading} />
        )}
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------- what Google shows

function Google({
  addresses,
  again,
  cancel,
  allow,
}: {
  addresses: string[];
  again: boolean;
  cancel: () => void;
  allow: (address: string) => void;
}) {
  const [chosen, setChosen] = useState(again ? addresses[0] : undefined);
  return (
    <>
      <p className="-m-(--space-4) mb-0 flex items-center justify-center gap-1.5 border-b border-hair bg-(--wash) p-(--space-2) text-xs text-text-2">
        <Lock aria-hidden className="size-3 text-icon" />
        accounts.google.com, in your browser
      </p>
      {chosen === undefined ? (
        <>
          <DialogHeader className="items-center py-(--space-2) text-center">
            <DialogTitle>Choose an account</DialogTitle>
            <DialogDescription>to continue to Snowblocks</DialogDescription>
          </DialogHeader>
          <ul className="divide-y divide-hair rounded-xl border border-hair">
            {addresses.map((address) => (
              <li key={address}>
                <button
                  type="button"
                  onClick={() => setChosen(address)}
                  className="flex w-full items-center gap-3 px-(--space-3) py-(--space-2-5) text-left hover:bg-(--wash-hover) focus-visible:outline-2 focus-visible:-outline-offset-2"
                >
                  <span
                    aria-hidden
                    className="grid size-7 place-items-center rounded-full bg-(--wash-press) text-xs font-medium uppercase"
                  >
                    {address[0]}
                  </span>
                  <span className="min-w-0 truncate">{address}</span>
                </button>
              </li>
            ))}
          </ul>
          <DialogFooter>
            <Button variant="outline" onClick={cancel}>
              Cancel
            </Button>
          </DialogFooter>
        </>
      ) : (
        <>
          <DialogHeader className="items-center py-(--space-2) text-center">
            <DialogTitle>Snowblocks wants to use your account</DialogTitle>
            <DialogDescription>{chosen}</DialogDescription>
          </DialogHeader>
          <ul className="divide-y divide-hair rounded-xl border border-hair px-(--space-3)">
            <Wish icon={<Mail />}>Read your email</Wish>
            <Wish icon={<Send />}>Send email as you</Wish>
            <Wish icon={<Calendar />}>See and change your calendar</Wish>
          </ul>
          <DialogFooter>
            <Button variant="outline" onClick={cancel}>
              Cancel
            </Button>
            <Button autoFocus onClick={() => allow(chosen)}>
              Allow
            </Button>
          </DialogFooter>
        </>
      )}
    </>
  );
}
const Wish = ({ icon, children }: { icon: ReactNode; children: ReactNode }) => (
  <li className="flex items-center gap-2.5 py-(--space-2-5) [&_svg]:size-4 [&_svg]:text-icon">
    {icon}
    {children}
  </li>
);

// ---------------------------------------------------------------- what colleagues see

const LEVELS: { id: Share; name: string }[] = [
  { id: "who", name: "Who and when" },
  { id: "subject", name: "Who, when and the subject" },
  { id: "all", name: "Everything" },
];

function Sees({ next }: { next: () => void }) {
  const { share } = useConnections();
  return (
    <form
      className="flex min-w-0 flex-col gap-(--space-5)"
      onSubmit={(event) => {
        event.preventDefault();
        next();
      }}
    >
      <DialogHeader>
        <DialogTitle>What do colleagues see of your mail?</DialogTitle>
        <DialogDescription>
          Only mail with contacts and companies. You can open a single conversation to them later.
        </DialogDescription>
      </DialogHeader>
      <RadioGroup
        aria-label="What colleagues see"
        value={share}
        onValueChange={(value) => change({ share: value as Share })}
        className="gap-0 divide-y divide-hair rounded-xl border border-hair"
      >
        {LEVELS.map(({ id, name }) => (
          <label
            key={id}
            className="flex cursor-pointer items-center gap-3 px-(--space-3) py-(--space-2-5) first:rounded-t-xl last:rounded-b-xl hover:bg-(--wash-hover) has-data-checked:font-medium"
          >
            <RadioGroupItem value={id} />
            {name}
          </label>
        ))}
      </RadioGroup>
      <figure className="flex flex-col gap-(--space-2)">
        <figcaption className="text-xs text-text-2">What Jonas sees at Halden Robotics</figcaption>
        <Seen share={share} />
      </figure>
      <NeverFirst />
      <DialogFooter>
        <Button type="submit">Read my mailbox</Button>
      </DialogFooter>
    </form>
  );
}

/** One conversation as a colleague finds it on the company's page. */
function Seen({ share }: { share: Share }) {
  return (
    <div className="flex items-start gap-(--space-3) rounded-xl bg-(--wash) px-(--space-3) py-(--space-2-5)">
      <MemberMark id={MY_ID} size="md" />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <div className="flex items-baseline gap-2">
          <span className={cn("min-w-0 truncate", share === "who" ? "text-text-2" : "font-medium")}>
            {share === "who" ? "Subject hidden" : "Pilot in one warehouse"}
          </span>
          <span className="ml-auto shrink-0 text-xs text-text-2">4 Dec, 16:21</span>
        </div>
        <span className="truncate text-text-2">Mara Voss to Ines Castell</span>
        <p
          className={cn("text-pretty", share !== "all" && "flex items-center gap-1.5 text-text-2")}
        >
          {share === "all" ? (
            "The team liked it. We would start with one warehouse and 25 people, six weeks."
          ) : (
            <>
              <Lock aria-hidden className="size-3.5 shrink-0 text-icon" />
              Only Mara can read this email.
            </>
          )}
        </p>
      </div>
    </div>
  );
}

/** Private addresses are named before anything is read, or it would be too late for them. */
function NeverFirst() {
  const { never } = useConnections();
  const [text, setText] = useState("");
  const [wrong, setWrong] = useState("");
  const add = () => {
    const read = readAddress(text);
    if ("wrong" in read) return setWrong(read.wrong);
    if (!never.includes(read.value)) change({ never: [read.value, ...connections().never] });
    setText("");
  };
  return (
    <div className="flex flex-col gap-(--space-1-5)">
      <label htmlFor="never-first" className="font-medium">
        Never read
      </label>
      <div className="flex gap-2">
        <Input
          id="never-first"
          value={text}
          placeholder="Address or domain, such as family.example"
          autoCapitalize="none"
          spellCheck={false}
          aria-invalid={!!wrong || undefined}
          onChange={(event) => {
            setText(event.target.value);
            setWrong("");
          }}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || !text.trim()) return;
            event.preventDefault();
            add();
          }}
        />
        <Button type="button" variant="outline" disabled={!text.trim()} onClick={add}>
          Add
        </Button>
      </div>
      {wrong && (
        <p role="alert" className="text-destructive">
          {wrong}
        </p>
      )}
      {never.length > 0 && (
        <ul className="flex flex-wrap gap-1">
          {never.map((entry) => (
            <li
              key={entry}
              className="flex items-center rounded-lg bg-(--wash-on) pl-2 text-sm wrap-anywhere"
            >
              {entry}
              <RemoveButton
                label={`Read ${entry}`}
                onClick={() =>
                  change({ never: connections().never.filter((one) => one !== entry) })
                }
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- the first reading

export function Found({ reading }: { reading: Reading }) {
  const numbers: [string, number][] = [
    ["Contacts", reading.contacts],
    ["Companies", reading.companies],
    ["Emails", reading.mails],
    ["Meetings", reading.meetings],
  ];
  return (
    <dl className="grid grid-cols-2 gap-y-(--space-3) rounded-xl border border-hair py-(--space-3) sm:grid-cols-4">
      {numbers.map(([label, value]) => (
        <div key={label} className="flex flex-col border-hair px-(--space-4) not-first:sm:border-l">
          <dt className="text-xs text-text-2">{label}</dt>
          <dd className="type-title text-xl tabular-nums">{value.toLocaleString("en-US")}</dd>
        </div>
      ))}
    </dl>
  );
}

function FirstReading({ reading }: { reading: Reading | null }) {
  if (!reading) return null;
  const { finished, done, left } = reading;
  return (
    <>
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2">
          {finished && <Check aria-hidden className="size-4 text-mark-green" />}
          {finished ? "Your mailbox is in the CRM" : "Reading your mailbox"}
        </DialogTitle>
        <DialogDescription>
          {finished
            ? left > 0
              ? `${String(left)} senders were left out, because nobody ever wrote back to them.`
              : "New mail and meetings come in by themselves."
            : "The last twelve months of mail and calendar. It goes on when you close this window."}
        </DialogDescription>
      </DialogHeader>
      {!finished && <Progress value={done} aria-label="Reading your mailbox" />}
      <Found reading={reading} />
      <DialogFooter>
        {finished ? (
          <>
            <Button
              variant="outline"
              onClick={() => {
                endReading();
                closeOverlay();
              }}
            >
              Close
            </Button>
            <Button
              onClick={() => {
                endReading();
                go("b/crm/contacts");
              }}
            >
              Show contacts
            </Button>
          </>
        ) : (
          <Button variant="outline" onClick={closeOverlay}>
            Close
          </Button>
        )}
      </DialogFooter>
    </>
  );
}

// ---------------------------------------------------------------- an account for the team

function NewShared({ address }: { address: string }) {
  const [only, setOnly] = useState<string[]>();
  const [uses, setUses] = useState<Use[]>(["inbox"]);
  return (
    <form
      className="flex min-w-0 flex-col gap-(--space-5)"
      onSubmit={(event) => {
        event.preventDefault();
        const others = connections().shared.filter((one) => one.name !== address);
        change({
          shared: [
            ...others,
            {
              id: newId("account"),
              app: "gmail",
              name: address,
              by: MY_ID,
              uses,
              state: "works",
              since: "2026-12-16",
              ...(only ? { only } : {}),
            },
          ],
        });
        closeOverlay();
        toast(`${address} is connected`);
      }}
    >
      <DialogHeader>
        <DialogTitle>{address}</DialogTitle>
        <DialogDescription>Who may use it, and for what?</DialogDescription>
      </DialogHeader>
      <div className="flex flex-col divide-y divide-hair rounded-xl border border-hair px-(--space-3)">
        <div className="flex min-h-(--item-h) items-center justify-between gap-4">
          Who can use it
          <WhoCan name={address} only={only} onChange={setOnly} />
        </div>
        <div className="flex min-h-(--item-h) flex-wrap items-center justify-between gap-x-4 gap-y-2 py-(--space-2-5)">
          Used by
          <Uses
            of={uses}
            label="Used by"
            toggle={(use, on) =>
              setUses((all) => (on ? [...all, use] : all.filter((one) => one !== use)))
            }
          />
        </div>
      </div>
      <DialogFooter>
        <Button type="submit">Add the account</Button>
      </DialogFooter>
    </form>
  );
}
