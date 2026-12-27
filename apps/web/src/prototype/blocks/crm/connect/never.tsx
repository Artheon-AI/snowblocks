// PROTOTYPE ONLY. Addresses and domains whose mail and meetings never come in, yours and those that
// hold for every mailbox, in one window.
import { X } from "lucide-react";
import { useState } from "react";

import { useManages } from "../../../nav";
import { List, Pick } from "../../../pages/settings-parts";
import { Button } from "../../../ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "../../../ui/dialog";
import { Input } from "../../../ui/input";
import { neverRead, readAddress, readAgain, useConnections } from "./store";

const FOR = [
  { value: "me", label: "For me" },
  { value: "all", label: "For everyone" },
];

export function NeverWindow({ close }: { close: () => void }) {
  const { never, neverAll } = useConnections();
  const manages = useManages();
  const [text, setText] = useState("");
  const [whose, setWhose] = useState("me");
  const [wrong, setWrong] = useState("");
  const add = () => {
    const read = readAddress(text);
    if ("wrong" in read) return setWrong(read.wrong);
    if (never.includes(read.value) || neverAll.includes(read.value))
      return setWrong(`${read.value} is on the list already.`);
    neverRead(read.value, whose === "all");
    setText("");
  };
  const entries = [
    ...never.map((value) => ({ value, everyone: false })),
    ...neverAll.map((value) => ({ value, everyone: true })),
  ];
  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <DialogContent className="gap-(--space-4)">
        <DialogHeader>
          <DialogTitle>Never read</DialogTitle>
          <DialogDescription>
            Mail and meetings with these addresses stay out of the CRM.
          </DialogDescription>
        </DialogHeader>
        <form
          noValidate
          className="flex flex-col gap-(--space-1-5)"
          onSubmit={(event) => {
            event.preventDefault();
            add();
          }}
        >
          <div className="flex gap-2 max-sm:flex-wrap">
            <Input
              aria-label="Address or domain"
              placeholder="Address or domain"
              className="max-sm:basis-full"
              value={text}
              autoCapitalize="none"
              spellCheck={false}
              aria-invalid={!!wrong || undefined}
              onChange={(event) => {
                setText(event.target.value);
                setWrong("");
              }}
            />
            {manages && <Pick label="For whom" value={whose} onChange={setWhose} options={FOR} />}
            <Button type="submit" variant="outline">
              Add
            </Button>
          </div>
          {wrong && (
            <p role="alert" className="text-pretty text-destructive">
              {wrong}
            </p>
          )}
        </form>
        {entries.length > 0 && (
          <List
            label="Never read"
            className="max-h-72 overflow-y-auto rounded-xl border border-hair px-(--space-3)"
          >
            {entries.map(({ value, everyone }) => (
              <li key={value} className="flex min-h-(--item-h) items-center gap-3 py-(--space-1)">
                <span className="min-w-0 flex-1 wrap-anywhere">
                  {value.includes("@") ? value : `@${value}`}
                </span>
                {everyone && <span className="text-text-2">For everyone</span>}
                {everyone && !manages ? (
                  <span className="w-7" />
                ) : (
                  <RemoveButton
                    label={`Read ${value} again`}
                    onClick={() => readAgain(value, everyone)}
                  />
                )}
              </li>
            ))}
          </List>
        )}
      </DialogContent>
    </Dialog>
  );
}

export function RemoveButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <Button variant="ghost" size="icon-sm" aria-label={label} title={label} onClick={onClick}>
      <X />
    </Button>
  );
}
