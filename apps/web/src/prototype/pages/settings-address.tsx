// PROTOTYPE ONLY. Settings, Snowblocks instance, Address: the one place to use your own domain. The
// record, the check and the switch are here. Get started and the title bar only lead to it.
import { Check, Copy, MoreHorizontal } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { openOverlay, useAdministrator } from "../nav";
import { rememberDomain, SERVER_IP, useAddress } from "../shared/address";
import { TextField } from "../shared/form-window";
import { useProto } from "../state";
import { setTweak, useTweak } from "../tweaks";
import { Button } from "../ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu";
import { Spinner } from "../ui/spinner";
import { List, ListRow, Section, SettingsCard } from "./settings-parts";

/** Copy one thing, as an icon at the end of its row. */
function CopyIcon({ text, what }: { text: string; what: string }) {
  const [copied, setCopied] = useState(false);
  const Icon = copied ? Check : Copy;
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      aria-label={copied ? "Copied" : `Copy ${what}`}
      title={copied ? "Copied" : "Copy"}
      onClick={() => {
        void navigator.clipboard?.writeText(text).catch(() => undefined);
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1600);
      }}
    >
      <Icon className={copied ? "text-mark-green" : undefined} />
    </Button>
  );
}

export function AddressSection() {
  const address = useAddress();
  const administrator = useAdministrator();
  const [changing, setChanging] = useState(false);
  const wanted = useProto((s) => s.settings === "instance/address");
  const here = useRef<HTMLDivElement>(null);
  // The title bar and Get started lead straight to it.
  useEffect(() => {
    if (wanted) here.current?.scrollIntoView({ block: "start" });
  }, [wanted]);
  const later = useTweak("pages") === "later";
  const own = address.kind === "domain";
  const local = address.kind === "local";
  return (
    <div ref={here} className="scroll-mt-(--space-5)">
      <Section title="Address" bare>
        <SettingsCard>
          <List label="Address">
            {local && <ListRow title="This machine" note="Nobody else can open it" />}
            {local && administrator && later && (
              <ListRow
                title="Move to a server"
                description="Always on, and open from any device. Your data and accounts move along."
              >
                <Button variant="outline" onClick={() => openOverlay("move-server")}>
                  Move
                </Button>
              </ListRow>
            )}
            {own && (
              <ListRow inline title={address.main} note="Your domain">
                <CopyIcon text={`https://${address.main}`} what={address.main} />
                {administrator && (
                  <DropdownMenu>
                    <DropdownMenuTrigger
                      render={
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`More for ${address.main}`}
                        >
                          <MoreHorizontal />
                        </Button>
                      }
                    />
                    <DropdownMenuContent align="end" className="w-40">
                      <DropdownMenuItem onClick={() => setChanging(true)}>Change</DropdownMenuItem>
                      <DropdownMenuItem
                        onClick={() => {
                          rememberDomain(null);
                          setTweak("domain", "ip");
                        }}
                      >
                        Remove
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
              </ListRow>
            )}
            {!local && (
              <ListRow inline title={SERVER_IP} note="Your server’s IP address">
                <CopyIcon text={`https://${SERVER_IP}`} what={SERVER_IP} />
              </ListRow>
            )}
          </List>
        </SettingsCard>
        {administrator && !local && (!own || changing) && (
          <SettingsCard className="py-(--space-4)">
            <AddDomain
              title={own ? "Change your domain" : "Use your own domain"}
              {...(own ? { cancel: () => setChanging(false) } : {})}
              added={(domain) => {
                rememberDomain(domain);
                setTweak("domain", "own");
                setChanging(false);
              }}
            />
          </SettingsCard>
        )}
      </Section>
    </div>
  );
}

function AddDomain({
  title,
  cancel,
  added,
}: {
  title: string;
  cancel?: () => void;
  added: (domain: string) => void;
}) {
  const [typed, setTyped] = useState("");
  const [invalid, setInvalid] = useState(false);
  /** The domain whose record is on screen. */
  const [domain, setDomain] = useState<string>();
  const [looking, setLooking] = useState(false);

  useEffect(() => {
    if (!looking || !domain) return undefined;
    const timer = window.setTimeout(() => added(domain), 2400);
    return () => window.clearTimeout(timer);
    // Only the search starts it.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [looking, domain]);

  if (domain) {
    const labels = domain.split(".");
    const name = labels.length > 2 ? labels.slice(0, -2).join(".") : "@";
    return (
      <div className="flex flex-col gap-(--space-3)">
        <div>
          <h3 className="font-medium wrap-anywhere">Point {domain} to your server</h3>
          <p className="text-text-2">Add this record at your domain provider.</p>
        </div>
        <dl className="grid grid-cols-[auto_1fr] items-center gap-x-(--space-6) gap-y-(--space-2)">
          <Fact name="Type" value="A" />
          <Fact name="Name" value={name} copy />
          <Fact name="Value" value={SERVER_IP} copy />
        </dl>
        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-hair pt-(--space-4)">
          <p role="status" className="mr-auto flex items-center gap-2 text-text-2">
            {looking && (
              <>
                <Spinner className="size-4" />
                Looking for the record
              </>
            )}
          </p>
          <Button
            variant="ghost"
            onClick={() => {
              setLooking(false);
              setDomain(undefined);
              cancel?.();
            }}
          >
            Cancel
          </Button>
          <Button disabled={looking} onClick={() => setLooking(true)}>
            Use this domain
          </Button>
        </div>
      </div>
    );
  }
  return (
    <form
      noValidate
      className="flex flex-col gap-(--space-3)"
      onSubmit={(event) => {
        event.preventDefault();
        const clean = typed
          .trim()
          .replace(/^https?:\/\//, "")
          .replace(/\/.*$/, "")
          .toLowerCase();
        if (/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(clean) && !/^[\d.]+$/.test(clean)) setDomain(clean);
        else setInvalid(true);
      }}
    >
      <TextField
        label={title}
        placeholder="snowblocks.yourcompany.com"
        value={typed}
        onChange={(next) => {
          setTyped(next);
          setInvalid(false);
        }}
        error={invalid && "Enter a domain, like snowblocks.yourcompany.com."}
      />
      <div className="flex justify-end gap-2">
        {cancel && (
          <Button type="button" variant="ghost" onClick={cancel}>
            Cancel
          </Button>
        )}
        <Button type="submit" variant="outline">
          Continue
        </Button>
      </div>
    </form>
  );
}

function Fact({ name, value, copy = false }: { name: string; value: string; copy?: boolean }) {
  return (
    <>
      <dt className="text-text-2">{name}</dt>
      <dd className="flex min-h-(--ctl-sm) items-center justify-between gap-2 wrap-anywhere">
        {value}
        {copy && <CopyIcon text={value} what={name.toLowerCase()} />}
      </dd>
    </>
  );
}
