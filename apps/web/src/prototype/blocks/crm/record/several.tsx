// PROTOTYPE ONLY. What a contact has several of. The main one stands in its own field, and the other
// addresses, numbers and companies stand under it, each with a menu of its own.
import { Copy, MoreHorizontal, Plus, Star, X } from "lucide-react";
import { useState } from "react";

import { looksOnly } from "../../../nav";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "../../../ui/dropdown-menu";
import { Input } from "../../../ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "../../../ui/popover";
import { told } from "../actions";
import { Fact, Show } from "../fields";
import { inOrder, manyOf } from "../many";
import { recordIn, setField, type Data, type Field, type Rec } from "../model";
import { PickRecord } from "../pickers";
import { fieldAt, TITLE_AT } from "../schema";
import { readValue } from "../values";
import { copyText } from "./copy";

const WORDS: Record<string, { one: string; add: string; wrong: string }> = {
  emails: {
    one: "email address",
    add: "Add another email address",
    wrong: "This is not an email address.",
  },
  phones: {
    one: "phone number",
    add: "Add another phone number",
    wrong: "This is not a phone number.",
  },
  companies: { one: "company", add: "Add another company", wrong: "" },
};
/** "Add another email address", for a field a contact can have several of once it has one. */
export const addWords = (rec: Rec, path: string): string | undefined => {
  const many = rec.kind === "person" ? manyOf(path) : undefined;
  return many && !looksOnly() && inOrder(rec.values, many).length > 0
    ? WORDS[many]?.add
    : undefined;
};

const QUIET =
  "flex min-h-(--row-h) items-center gap-1.5 self-start rounded-md px-2 text-text-3 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring";

export function Several({
  data,
  rec,
  field,
  adding,
  onAdding,
}: {
  data: Data;
  rec: Rec;
  field: Field;
  adding: boolean;
  onAdding: (adding: boolean) => void;
}) {
  const many = manyOf(field.id) ?? "";
  const words = WORDS[many];
  const all = inOrder(rec.values, many);
  if (!words || (all.length < 2 && !adding)) return null;
  const nameOf = (one: string) =>
    many === "companies" ? (recordIn(data, one)?.name ?? "The company") : one;
  const save = (next: string[], said: string) => told(said, setField(rec.ref, many, next));
  return (
    <div className="flex min-w-0 flex-col">
      {all.slice(1).map((one) => {
        const at = `${TITLE_AT}${one}`;
        const title = many === "companies" ? fieldAt(data, "person", at) : undefined;
        return (
          <div key={one} className="group/one relative flex min-w-0 flex-col pr-7">
            <span className="flex min-h-(--row-h) min-w-0 items-center px-2">
              <Show
                data={data}
                row={{ key: rec.ref, rec }}
                path={field.id}
                field={field}
                value={one}
                links
              />
            </span>
            {title && (
              <Fact
                data={data}
                row={{ key: rec.ref, rec }}
                path={at}
                field={title}
                add="Add a job title"
                className="-mt-1 min-h-6 text-text-2"
              />
            )}
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <button
                    type="button"
                    aria-label={`More about ${nameOf(one)}`}
                    title="More"
                    className="absolute top-[calc(var(--row-h)/2)] right-0.5 grid size-(--ctl-xs) -translate-y-1/2 place-items-center rounded-md bg-panel text-icon opacity-0 outline-none group-hover/one:opacity-100 hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring aria-expanded:opacity-100 pointer-coarse:opacity-70"
                  />
                }
              >
                <MoreHorizontal className="size-3.5" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-52">
                <DropdownMenuGroup>
                  <DropdownMenuItem
                    data-changes
                    onClick={() =>
                      save(
                        [one, ...all.filter((other) => other !== one)],
                        `${nameOf(one)} is the main ${words.one}`,
                      )
                    }
                  >
                    <Star /> Make it the main one
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={() => copyText(nameOf(one), `${nameOf(one)} is copied`)}
                  >
                    <Copy /> Copy
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    data-changes
                    onClick={() =>
                      save(
                        all.filter((other) => other !== one),
                        `${nameOf(one)} is removed`,
                      )
                    }
                  >
                    <X /> Remove
                  </DropdownMenuItem>
                </DropdownMenuGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        );
      })}
      {many === "companies" ? (
        <Popover open={adding} onOpenChange={onAdding}>
          <PopoverTrigger
            data-changes
            render={<button type="button" aria-label={words.add} className={QUIET} />}
          >
            <Plus className="size-3" aria-hidden />
            Add another
          </PopoverTrigger>
          <PopoverContent align="start" className="w-60 p-1">
            <PickRecord
              kind="company"
              value={[]}
              onPick={([ref]) => {
                onAdding(false);
                if (ref && !all.includes(ref)) save([...all, ref], `${nameOf(ref)} is added`);
              }}
            />
          </PopoverContent>
        </Popover>
      ) : adding ? (
        <Another
          field={field}
          words={words}
          done={(text) => {
            onAdding(false);
            if (text && !all.includes(text)) save([...all, text], `${text} is added`);
          }}
        />
      ) : (
        <button
          data-changes
          type="button"
          aria-label={words.add}
          className={QUIET}
          onClick={() => onAdding(true)}
        >
          <Plus className="size-3" aria-hidden />
          Add another
        </button>
      )}
    </div>
  );
}

function Another({
  field,
  words,
  done,
}: {
  field: Field;
  words: { one: string; wrong: string };
  done: (text?: string) => void;
}) {
  const [text, setText] = useState("");
  const [wrong, setWrong] = useState(false);
  const keep = () => {
    if (!text.trim()) return done();
    const read = readValue(field, text);
    const fits = typeof read === "string" && (field.type !== "phone" || /\d{4}/.test(read));
    if (fits) done(read);
    else setWrong(true);
  };
  return (
    <div className="flex flex-col gap-1 py-1 pr-7">
      <Input
        autoFocus
        aria-label={`Another ${words.one}`}
        aria-invalid={wrong || undefined}
        value={text}
        placeholder={field.type === "email" ? "name@company.example" : "+44 20 7946 0000"}
        className="h-(--ctl-sm)"
        onChange={(event) => {
          setText(event.target.value);
          setWrong(false);
        }}
        onBlur={keep}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            keep();
          } else if (event.key === "Escape") {
            event.stopPropagation();
            done();
          }
        }}
      />
      {wrong && (
        <p role="alert" className="px-2 text-xs text-destructive">
          {words.wrong}
        </p>
      )}
    </div>
  );
}
