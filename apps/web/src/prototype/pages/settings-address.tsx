// PROTOTYPE ONLY. Settings, Snowblocks instance, Address: the one place to use your own domain. The
// record, the check and the switch are here. Get started and the title bar only lead to it.
import { Check, MoreHorizontal } from "lucide-react";
import { useEffect, useId, useState, type FormEvent } from "react";
import { toast } from "sonner";

import { openOverlay } from "../nav";
import { rememberDomain, SERVER_IP, useAddress } from "../shared/address";
import { setTweak } from "../tweaks";
import { Button } from "../ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu";
import { Field, FieldDescription, FieldLabel } from "../ui/field";
import { Input } from "../ui/input";
import { Spinner } from "../ui/spinner";
import { CopyButton, Facts, List, ListRow, Section } from "./settings-parts";
import { completeStep } from "./start-model";

type Stage = "idle" | "typing" | "waiting" | "ready";

export function AddressPage() {
  const address = useAddress();
  const id = useId();
  const [stage, setStage] = useState<Stage>("idle");
  const [domain, setDomain] = useState("");
  const [invalid, setInvalid] = useState(false);
  const clean = domain
    .trim()
    .replace(/^https?:\/\//, "")
    .replace(/\/.*$/, "")
    .toLowerCase();
  const labels = clean.split(".");
  const name = labels.length > 2 ? labels.slice(0, -2).join(".") : "@";

  useEffect(() => {
    if (stage !== "waiting") return undefined;
    const timer = window.setTimeout(() => setStage("ready"), 3200);
    return () => window.clearTimeout(timer);
  }, [stage]);

  const reset = () => {
    setStage("idle");
    setDomain("");
    setInvalid(false);
  };

  if (address.kind === "local") {
    return (
      <Section>
        <List>
          <ListRow inline title="This machine" description="Nobody else can open it" />
          <ListRow
            inline
            title="Move to a server"
            description="Always on, and open from any device. Your data and accounts move along."
          >
            <Button variant="outline" size="sm" onClick={() => openOverlay("move-server")}>
              Move
            </Button>
          </ListRow>
        </List>
      </Section>
    );
  }

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(clean) || /^[\d.]+$/.test(clean)) {
      setInvalid(true);
      return;
    }
    setStage("waiting");
  };

  const use = () => {
    rememberDomain(clean);
    setTweak("domain", "own");
    completeStep("domain");
    toast(`Snowblocks is now at ${clean}`);
    reset();
  };

  const own = address.kind === "domain";

  const adding = stage === "waiting" || stage === "ready";

  return (
    <>
      <Section>
        <List>
          {own && (
            <ListRow inline title={address.main} description="Your domain">
              <CopyButton text={`https://${address.main}`} />
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <Button variant="ghost" size="icon-sm" aria-label="More for this domain">
                      <MoreHorizontal />
                    </Button>
                  }
                />
                <DropdownMenuContent align="end" className="w-40">
                  <DropdownMenuItem onClick={() => setStage("typing")}>Change</DropdownMenuItem>
                  <DropdownMenuItem
                    variant="destructive"
                    onClick={() => {
                      rememberDomain(null);
                      setTweak("domain", "ip");
                    }}
                  >
                    Remove
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </ListRow>
          )}
          <ListRow inline title={SERVER_IP} description="Your server's IP address">
            <CopyButton text={`https://${SERVER_IP}`} />
          </ListRow>
        </List>
      </Section>

      {adding && (
        <Section
          title={`Point ${clean} to your server`}
          description="Add this record at your domain provider."
        >
          <Facts
            rows={[
              ["Type", "A"],
              ["Name", <Copied key="name" text={name} />],
              ["Value", <Copied key="value" text={SERVER_IP} />],
            ]}
          />
          <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-(--space-4)">
            <p className="flex items-center gap-2 text-muted-foreground" aria-live="polite">
              {stage === "ready" ? (
                <>
                  <Check className="size-4 text-success" />
                  Ready
                </>
              ) : (
                <>
                  <Spinner className="size-4" />
                  Looking for the record
                </>
              )}
            </p>
            <div className="flex gap-2">
              <Button variant="ghost" size="sm" onClick={reset}>
                Cancel
              </Button>
              <Button size="sm" disabled={stage !== "ready"} onClick={use}>
                Use this domain
              </Button>
            </div>
          </div>
        </Section>
      )}

      {!adding && (!own || stage === "typing") && (
        <Section title={own ? "Change your domain" : "Use your own domain"}>
          <form onSubmit={submit}>
            <Field {...(invalid ? { "data-invalid": true } : {})}>
              <FieldLabel htmlFor={`${id}-domain`} className="sr-only">
                Domain
              </FieldLabel>
              <div className="flex gap-2">
                <Input
                  id={`${id}-domain`}
                  value={domain}
                  onChange={(event) => {
                    setDomain(event.target.value);
                    setInvalid(false);
                  }}
                  placeholder="snowblocks.yourcompany.com"
                  autoComplete="off"
                  spellCheck={false}
                  aria-invalid={invalid}
                />
                <Button type="submit" variant="outline">
                  Continue
                </Button>
                {own && (
                  <Button type="button" variant="ghost" onClick={reset}>
                    Cancel
                  </Button>
                )}
              </div>
              {invalid && (
                <FieldDescription>
                  Enter a domain, like snowblocks.yourcompany.com.
                </FieldDescription>
              )}
            </Field>
          </form>
        </Section>
      )}
    </>
  );
}

function Copied({ text }: { text: string }) {
  return (
    <span className="-my-1 flex items-center gap-2">
      {text}
      <CopyButton text={text} variant="ghost" size="xs" />
    </span>
  );
}
