// PROTOTYPE ONLY. Bringing somebody into the CRM from another block, in one window: the contact, the
// company that is there or is new, and a deal for whoever wants one. The marks beside a lead, a reply
// and a guest are here too, so that all of them say it the same way.
import { ArrowRight, Handshake, Plus } from "lucide-react";
import { useId, useState } from "react";

import { cn } from "@/lib/utils";

import { closeOverlay, openRecord, useBlocks } from "../../../nav";
import { FormWindow, TextField } from "../../../shared/form-window";
import { Button } from "../../../ui/button";
import { Switch } from "../../../ui/switch";
import { openWindow, type Ask } from "../actions";
import { FormField } from "../form";
import { RecordMark } from "../marks";
import { MY_ID, recordIn, useCrm, type Value } from "../model";
import { isRef, nameIn } from "../new-deal";
import { fieldAt, isMoney, NO_MONEY } from "../schema";
import { Understood } from "../step-input";
import { MoneyFields } from "../value-fields";
import { WhoField } from "../who-field";
import {
  addLead,
  companyNamed,
  contactOf,
  leadRef,
  moveLead,
  moveLeads,
  openDealOf,
  type Person,
} from "./leads";

const text = (value: Value) => (typeof value === "string" ? value : "");

export function LeadWindow({ ask }: { ask: Ask }) {
  const data = useCrm();
  const from = (text(ask.values?.from) || "leads") as Person["from"];
  const [person] = useState<Person>({
    name: ask.name ?? "",
    lead: text(ask.values?.lead),
    title: text(ask.values?.title),
    company: text(ask.values?.company),
    from,
  });
  const there = contactOf(data, person);
  const [name, setName] = useState(person.name);
  const [title, setTitle] = useState(person.title ?? "");
  const [email, setEmail] = useState("");
  const [owner, setOwner] = useState<Value>(MY_ID);
  const [company, setCompany] = useState<string | undefined>(
    () => companyNamed(data, person.company)?.ref ?? person.company ?? undefined,
  );
  const [withDeal, setWithDeal] = useState(false);
  const [about, setAbout] = useState("");
  const [money, setMoney] = useState<Value>(NO_MONEY);
  const [step, setStep] = useState("");
  const [missing, setMissing] = useState(false);
  const at = there ? text(there.values.company) || undefined : company || undefined;
  const ownerField = fieldAt(data, "person", "owner");
  const dealId = useId();

  const save = () => {
    const who = name.trim();
    if (!there && !who) return setMissing(true);
    moveLead({
      lead: person.lead ?? "",
      from,
      contact: there?.ref,
      name: there?.name ?? who,
      company: at,
      values: {
        owner,
        ...(title.trim() ? { title: title.trim() } : {}),
        ...(email.trim() ? { email: email.trim().toLowerCase() } : {}),
      },
      ...(withDeal
        ? {
            deal: {
              name: [nameIn(data, at) || who, about.trim()].filter(Boolean).join(", "),
              values: { owner, value: money },
              step,
            },
          }
        : {}),
    });
    closeOverlay();
  };
  return (
    <FormWindow
      title={there ? `${there.name} is a contact already` : `Add ${person.name} to the CRM`}
      submit={there ? "Link the lead" : withDeal ? "Add contact and deal" : "Add contact"}
      close={closeOverlay}
      onSubmit={save}
    >
      {there ? (
        <div className="flex items-center gap-(--space-3) rounded-xl border border-hair p-(--space-3)">
          <RecordMark rec={there} size="md" />
          <span className="flex min-w-0 flex-1 flex-col leading-tight">
            <span className="truncate font-medium">{there.name}</span>
            <span className="truncate text-text-2">
              {[text(there.values.title), nameIn(data, at)].filter(Boolean).join(", ")}
            </span>
          </span>
        </div>
      ) : (
        <>
          <TextField
            label="Name"
            value={name}
            onChange={(next) => {
              setName(next);
              setMissing(false);
            }}
            error={missing && "Give the contact a name."}
          />
          <div className="flex gap-(--space-3)">
            <WhoField
              kind="company"
              value={company ? [company] : []}
              onChange={([next]) => setCompany(next)}
            />
            {ownerField && (
              <FormField kind="person" field={ownerField} value={owner} onChange={setOwner} />
            )}
          </div>
          <div className="flex gap-(--space-3) max-sm:flex-col">
            <TextField label="Job title" value={title} onChange={setTitle} />
            <TextField
              label="Email"
              type="email"
              value={email}
              onChange={setEmail}
              placeholder="name@company.example"
            />
          </div>
        </>
      )}
      <div className="flex flex-col gap-(--space-4) border-t border-hair pt-(--space-4)">
        <div className="flex items-center gap-3">
          <label htmlFor={dealId} className="flex-1 font-medium">
            Start a deal
          </label>
          <Switch id={dealId} checked={withDeal} onCheckedChange={setWithDeal} />
        </div>
        {withDeal && (
          <>
            <TextField
              label="What it is about"
              value={about}
              onChange={setAbout}
              placeholder="Pilot, 25 seats, renewal"
              autoFocus
            />
            <MoneyFields value={isMoney(money) ? money : NO_MONEY} onChange={setMoney} />
            <TextField
              label="Next step"
              value={step}
              onChange={setStep}
              placeholder="Send proposal, Friday"
            >
              {step.trim() && <Understood line={step} />}
            </TextField>
          </>
        )}
      </div>
    </FormWindow>
  );
}

/** Several leads become contacts, each at their company. */
export function LeadsWindow({ ask }: { ask: Ask }) {
  const data = useCrm();
  const [owner, setOwner] = useState<Value>(MY_ID);
  const ownerField = fieldAt(data, "person", "owner");
  const leads = ask.leads ?? [];
  return (
    <FormWindow
      title={`Add ${String(leads.length)} leads to the CRM`}
      submit={`Add ${String(leads.length)} contacts`}
      close={closeOverlay}
      onSubmit={() => {
        moveLeads(leads, owner);
        closeOverlay();
      }}
    >
      <ul className="max-h-72 divide-y divide-hair overflow-y-auto rounded-xl border border-hair">
        {leads.map((lead) => {
          const company = companyNamed(data, lead.company);
          return (
            <li
              key={leadRef(lead)}
              className="flex min-w-0 items-center gap-(--space-3) px-(--space-3) py-(--space-2)"
            >
              <span className="flex min-w-0 flex-1 flex-col leading-tight">
                <span className="truncate font-medium">{lead.name}</span>
                <span className="truncate text-text-2">{lead.title}</span>
              </span>
              <span className="flex min-w-0 items-center gap-1.5">
                {company && <RecordMark rec={company} size="xs" />}
                <span className="truncate">{company?.name ?? lead.company}</span>
                {!company && <span className="shrink-0 text-text-3">New</span>}
              </span>
            </li>
          );
        })}
      </ul>
      {ownerField && (
        <FormField kind="person" field={ownerField} value={owner} onChange={setOwner} />
      )}
    </FormWindow>
  );
}

// ---------------------------------------------------------------- beside a lead, a reply, a guest

/** The contact somebody is in the CRM, or the button that makes them one. */
export function InCrm({
  person,
  quiet = false,
  deal = false,
  className,
}: {
  person: Person;
  /** In a row the button waits for the pointer or the keyboard. */
  quiet?: boolean;
  /** Offers a deal too, when there is none open. */
  deal?: boolean;
  className?: string;
}) {
  const data = useCrm();
  const has = useBlocks().some((block) => block.id === "crm");
  if (!has) return null;
  const contact = contactOf(data, person);
  if (!contact)
    return (
      <Button
        data-changes
        variant="outline"
        size="sm"
        aria-label={`Add ${person.name} to the CRM`}
        onClick={(event) => {
          event.stopPropagation();
          addLead(person);
        }}
        className={cn(
          quiet &&
            "opacity-0 group-hover/line:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100",
          className,
        )}
      >
        <Plus data-icon="inline-start" />
        <span className={cn(quiet && "@max-2xl:sr-only")}>Add to CRM</span>
      </Button>
    );
  const open = deal ? openDealOf(data, contact) : undefined;
  const company = recordIn(data, text(contact.values.company));
  return (
    <span className={cn("inline-flex min-w-0 items-center gap-(--space-3)", className)}>
      <button
        type="button"
        onClick={(event) => {
          event.stopPropagation();
          openRecord((open ?? contact).ref);
        }}
        className="inline-flex min-w-0 items-center gap-1 rounded-sm text-text-2 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
      >
        {open && <Handshake aria-hidden className="size-3.5 shrink-0 text-icon" />}
        <span className="truncate">{open ? open.name : "Open in CRM"}</span>
        {!open && <ArrowRight aria-hidden className="size-3 shrink-0" />}
      </button>
      {deal && !open && (
        <Button
          variant="outline"
          size="sm"
          onClick={() =>
            openWindow("new-deal", {
              values: {
                contacts: [contact.ref],
                ...(company && isRef(company.ref) ? { company: company.ref } : {}),
              },
            })
          }
        >
          <Handshake data-icon="inline-start" />
          Start a deal
        </Button>
      )}
    </span>
  );
}
