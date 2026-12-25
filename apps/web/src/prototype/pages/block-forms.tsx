// PROTOTYPE ONLY. The forms that add an app or a custom block, each in the window it was opened from
// (add-window.tsx, choose-blocks.tsx), and the windows that change a block, give it to everyone and
// remove it.
import { useId, useState } from "react";

import { cn } from "@/lib/utils";

import { addressFrom, appOf, type App } from "../apps";
import type { Block } from "../data";
import {
  asItComes,
  closeOverlay,
  detailsOf,
  editBlock,
  leaveBlock,
  removeBlock,
  repositoryIn,
  shareBlock,
  useBlocks,
  useWorkspace,
} from "../nav";
import {
  Choice,
  Choices,
  FormWindow,
  PICKED_COLOUR,
  Question,
  TextField,
} from "../shared/form-window";
import { GLYPHS, PAINTS } from "../shared/glyphs";
import { AppIcon, paletteProps } from "../shared/identity";
import { LOGO, type BlockDetails } from "../state";
import { Button } from "../ui/button";
import { InputGroup, InputGroupAddon, InputGroupInput, InputGroupText } from "../ui/input-group";
import { Segmented } from "./settings-parts";
import { ShelfPage } from "./shelf";

const FRESH: BlockDetails = { name: "", address: "", hue: 250, glyph: null };

type Problem = "name" | "taken" | "address";

const ADDRESS_PROBLEM =
  "Use a web address that starts with http:// or https://, without a username or password.";

/** An address someone can open, without a secret in it. */
function opens(address: string): boolean {
  const url = URL.parse(address.trim());
  return (
    !!url && /^https?:$/.test(url.protocol) && !!url.hostname && !url.username && !url.password
  );
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

function check({ name, address }: BlockDetails, taken: string[]): Problem | undefined {
  if (!name.trim() || name.trim().length > 100) return "name";
  if (taken.some((other) => same(other, name))) return "taken";
  return opens(address) ? undefined : "address";
}

// ---------------------------------------------------------------- who gets it

type Who = { personal: boolean; onChange: (personal: boolean) => void };

/** Who gets an app: everyone here, or whoever adds it. Only an Owner or Admin is asked. */
export function Audience({ personal, onChange }: Who) {
  return (
    <Segmented
      label="Add apps for"
      value={personal ? "me" : "everyone"}
      onChange={(next) => onChange(next === "me")}
      options={[
        { value: "everyone", label: "Everyone" },
        { value: "me", label: "Just me" },
      ]}
    />
  );
}

/** The same choice in a form, with a name of its own. */
function AudienceField(props: Who) {
  return (
    <div className="flex flex-col gap-(--space-1-5)">
      <span className="font-medium">Add it for</span>
      <Audience {...props} />
    </div>
  );
}

// ---------------------------------------------------------------- name, address and picture

function useBlockForm(
  start: BlockDetails,
  save: (it: BlockDetails) => void,
  /** Names it may not have. */
  taken: string[] = [],
) {
  const [details, setDetails] = useState(start);
  const [problem, setProblem] = useState<Problem>();
  return {
    fields: {
      details,
      problem,
      change: (patch: Partial<BlockDetails>) => {
        setDetails((all) => ({ ...all, ...patch }));
        setProblem(undefined);
      },
    },
    onSubmit: () => {
      const wrong = check(details, taken);
      setProblem(wrong);
      if (wrong) return;
      save({ ...details, name: details.name.trim(), address: details.address.trim() });
    },
  };
}

function BlockFields({
  details: { name, address, hue, glyph },
  problem,
  change,
  app,
  personal = false,
  suggested = false,
  wide = false,
}: ReturnType<typeof useBlockForm>["fields"] & {
  /** A known app, whose logo is the first picture to choose. */
  app?: App | undefined;
  personal?: boolean;
  /** The name it starts with is a suggestion. */
  suggested?: boolean;
  /** Name and address stand side by side where there is room. */
  wide?: boolean;
}) {
  const id = useId();
  const Glyph = GLYPHS.find((entry) => entry.id === glyph)?.icon;
  const letter = (Array.from(name.trim())[0] ?? "A").toUpperCase();
  const logo = app && glyph === LOGO;
  const nameProblem =
    problem === "name"
      ? "Use 1 to 100 characters."
      : problem === "taken" && `You already have “${name.trim()}”. Use another name.`;
  return (
    <>
      <div className={cn("grid gap-(--space-4)", wide && "sm:grid-cols-2")}>
        <div className="flex items-start gap-3">
          {/* Beside the field, below the line its label takes. */}
          <span aria-hidden className="mt-[calc(1lh+var(--space-1-5))] shrink-0">
            {logo ? (
              <AppIcon app={app} className="size-(--ctl)" />
            ) : (
              <span
                className="tile grid size-(--ctl) place-items-center rounded-lg text-base font-semibold [&_svg]:size-[1.125rem]"
                {...paletteProps(hue)}
              >
                {Glyph ? <Glyph /> : letter}
              </span>
            )}
          </span>
          <TextField
            label="Name"
            placeholder="CRM"
            value={name}
            onChange={(next) => change({ name: next })}
            error={nameProblem}
            autoFocus
            selects={suggested}
          />
        </div>
        <TextField
          label="Web address"
          type="url"
          placeholder="https://crm.example.com"
          value={address}
          onChange={(next) => change({ address: next })}
          hint={
            personal
              ? "You sign in there as usual."
              : "Everyone signs in there with their own account."
          }
          error={problem === "address" && ADDRESS_PROBLEM}
        />
      </div>
      <Choices legend="Icon">
        {app && (
          <Choice
            name={`${id}-glyph`}
            label={`${app.name} logo`}
            checked={glyph === LOGO}
            onPick={() => change({ glyph: LOGO })}
          >
            <AppIcon app={app} size="xs" />
          </Choice>
        )}
        <Choice
          name={`${id}-glyph`}
          label="First letter"
          checked={glyph === null}
          onPick={() => change({ glyph: null })}
        >
          <span aria-hidden className="font-semibold">
            {letter}
          </span>
        </Choice>
        {GLYPHS.map(({ id: value, label, icon: Icon }) => (
          <Choice
            key={value}
            name={`${id}-glyph`}
            label={label}
            checked={glyph === value}
            onPick={() => change({ glyph: value })}
          >
            <Icon aria-hidden />
          </Choice>
        ))}
      </Choices>
      {/* A logo has colours of its own. */}
      {!logo && (
        <Choices legend="Colour">
          {PAINTS.map((paint) => (
            <Choice
              key={paint.label}
              name={`${id}-paint`}
              label={paint.label}
              checked={hue === paint.hue}
              onPick={() => change({ hue: paint.hue })}
            >
              <span
                aria-hidden
                className={cn("tile", PICKED_COLOUR)}
                {...paletteProps(paint.hue)}
              />
            </Choice>
          ))}
        </Choices>
      )}
    </>
  );
}

// ---------------------------------------------------------------- forms in the window of a list

/** `who` is missing where that is settled already. `submit` says what the button does there. */
type FormProps<Result> = {
  back: () => void;
  done: (result: Result) => void;
  who?: Who | undefined;
  submit?: string;
};

const Submit = ({ children }: { children: string }) => (
  <Button type="submit" className="ml-auto max-sm:w-full">
    <span className="truncate">{children}</span>
  </Button>
);

/** Any app that is not in the list. `name` is what someone searched for. */
export function OwnAppForm({
  name = "",
  personal = false,
  back,
  done,
  who,
  submit = "Add app",
}: FormProps<BlockDetails> & { name?: string; personal?: boolean }) {
  const form = useBlockForm({ ...FRESH, name: name.charAt(0).toUpperCase() + name.slice(1) }, done);
  return (
    <ShelfPage
      title="Add your own app"
      back={back}
      onSubmit={form.onSubmit}
      foot={<Submit>{submit}</Submit>}
    >
      <div className="flex flex-col gap-(--space-4)">
        <BlockFields {...form.fields} personal={personal} wide />
        {who && <AudienceField {...who} />}
      </div>
    </ShelfPage>
  );
}

/** An app from the list with everything filled in, for whoever has it already and wants another. */
export function AnotherAppForm({
  app,
  personal,
  back,
  done,
  who,
}: FormProps<BlockDetails> & { app: App; personal: boolean }) {
  const blocks = useBlocks();
  // As it was when the form opened. Adding it closes the form.
  const [{ taken, start }] = useState(() => {
    const names = blocks.map((block) => block.name);
    const first = blocks.find((block) => block.app === app.id);
    let name = app.name;
    for (let n = 2; names.some((other) => same(other, name)); n += 1)
      name = `${app.name} ${String(n)}`;
    return { taken: names, start: { ...asItComes(app, first?.external?.url ?? app.url), name } };
  });
  const form = useBlockForm(start, done, taken);
  const again = start.name !== app.name;
  return (
    <ShelfPage
      title={again ? `Add another ${app.name}` : `Add ${app.name}`}
      back={back}
      onSubmit={form.onSubmit}
      foot={<Submit>Add app</Submit>}
    >
      <div className="flex flex-col gap-(--space-4)">
        <BlockFields {...form.fields} app={app} personal={personal} suggested={again} wide />
        {who && <AudienceField {...who} />}
      </div>
    </ShelfPage>
  );
}

const CLOUD = "cloud";

/** A known app whose address differs per customer. It asks for that part and shows the whole. */
export function AddressForm({
  app,
  address: known = "",
  back,
  done,
  who,
  submit = `Add ${app.name}`,
}: FormProps<string> & {
  app: App;
  /** What was filled in before. */
  address?: string | undefined;
}) {
  const id = useId();
  const { ask } = app;
  const theirs = known !== "" && known.endsWith(ask?.after ?? "");
  const [where, setWhere] = useState(known === "" || theirs ? CLOUD : "own");
  const [part, setPart] = useState(
    theirs ? known.slice("https://".length, -(ask?.after.length ?? 0)) : "",
  );
  const [whole, setWhole] = useState(theirs ? "" : known);
  const [tried, setTried] = useState(false);
  if (!ask) return null;
  const cloud = where === CLOUD;
  const address = cloud ? addressFrom(ask, part) : opens(whole) ? whole.trim() : undefined;
  const wrong = tried && !address;
  const example = cloud
    ? `https://${ask.placeholder}${ask.after}`
    : `https://${app.id}.example.com`;
  return (
    <ShelfPage
      title={`Add ${app.name}`}
      back={back}
      onSubmit={() => {
        setTried(true);
        if (address) done(address);
      }}
      foot={<Submit>{submit}</Submit>}
    >
      <div className="flex flex-col gap-(--space-4)">
        {ask.hosted && (
          <Segmented
            label={`Where ${app.name} runs`}
            value={where}
            onChange={(next) => {
              setWhere(next);
              setTried(false);
            }}
            options={[
              { value: CLOUD, label: `${app.name} cloud` },
              { value: "own", label: "Our own server" },
            ]}
          />
        )}
        <div className="grid gap-(--space-4) sm:grid-cols-2">
          {cloud ? (
            <div className="flex min-w-0 flex-col gap-(--space-1-5)">
              <label htmlFor={id} className="font-medium">
                {ask.label}
              </label>
              <InputGroup>
                <InputGroupInput
                  key={where}
                  id={id}
                  value={part}
                  onChange={(event) => {
                    setPart(event.target.value);
                    setTried(false);
                  }}
                  placeholder={ask.placeholder}
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  autoFocus
                  aria-invalid={wrong || undefined}
                  aria-describedby={`${id}-help`}
                />
                <InputGroupAddon align="inline-end">
                  <InputGroupText>{ask.after}</InputGroupText>
                </InputGroupAddon>
              </InputGroup>
              <p
                id={`${id}-help`}
                role={wrong ? "alert" : undefined}
                className={cn("text-pretty", wrong ? "text-destructive" : "text-text-2")}
              >
                {wrong
                  ? part.trim()
                    ? "Use letters, numbers and hyphens."
                    : `Fill in the first part of the address you use for ${app.name}.`
                  : ask.hint}
              </p>
            </div>
          ) : (
            <TextField
              key={where}
              label="Web address"
              type="url"
              placeholder={example}
              value={whole}
              onChange={(next) => {
                setWhole(next);
                setTried(false);
              }}
              error={wrong && ADDRESS_PROBLEM}
              autoFocus
            />
          )}
          {/* What they get, before they press anything. */}
          <div className="flex min-w-0 flex-col gap-(--space-1-5)">
            <span className="font-medium">Opens</span>
            <div className="flex min-h-(--ctl) items-center gap-2.5">
              <AppIcon app={app} className="size-(--ctl)" />
              <p
                className={cn(
                  "min-w-0 font-mono text-xs wrap-anywhere",
                  address ? "text-foreground" : "text-text-3",
                )}
                aria-live="polite"
              >
                {address ?? example}
              </p>
            </div>
          </div>
        </div>
        {who && <AudienceField {...who} />}
      </div>
    </ShelfPage>
  );
}

/** A custom block that is not in the list. */
export function RepositoryForm({ back, done }: FormProps<string>) {
  const [link, setLink] = useState("");
  const [tried, setTried] = useState(false);
  const repository = repositoryIn(link);
  return (
    <ShelfPage
      title="Add a custom block"
      back={back}
      onSubmit={() => {
        setTried(true);
        if (repository) done(repository);
      }}
      foot={<Submit>Add block</Submit>}
    >
      <TextField
        label="Link of its repository"
        type="url"
        placeholder="https://github.com/acme/deal-room"
        value={link}
        onChange={(next) => {
          setLink(next);
          setTried(false);
        }}
        hint="It runs in your workspace, so add only what you trust."
        error={tried && !repository && "Use a link such as https://github.com/acme/deal-room."}
        autoFocus
      />
    </ShelfPage>
  );
}

// ---------------------------------------------------------------- one block

export function EditBlock({ block }: { block: Block }) {
  const { workspace } = useWorkspace();
  const personal = block.personal ?? false;
  const form = useBlockForm(detailsOf(block), (details) => {
    editBlock(block.id, details);
    closeOverlay();
  });
  return (
    <FormWindow
      title={`Edit ${block.name}`}
      {...(personal ? {} : { description: `Everyone in ${workspace.name} sees what you save.` })}
      submit="Save"
      hangs
      close={closeOverlay}
      onSubmit={form.onSubmit}
    >
      <BlockFields {...form.fields} app={appOf(block.app)} personal={personal} />
    </FormWindow>
  );
}

/** From a personal block to one of the workspace. Asked, because it cannot be taken back. */
export function ShareBlock({ block }: { block: Block }) {
  const { workspace } = useWorkspace();
  return (
    <Question
      title={`Share ${block.name} with everyone?`}
      text={`It joins the end of every rail in ${workspace.name} and belongs to the workspace from then on. You cannot make it personal again.`}
      action="Share"
      close={closeOverlay}
      onConfirm={() => {
        shareBlock(block.id);
        closeOverlay();
      }}
    />
  );
}

export function RemoveBlock({ block }: { block: Block }) {
  const { workspace } = useWorkspace();
  const { name } = workspace;
  return (
    <Question
      title={block.personal ? `Remove ${block.name}?` : `Remove ${block.name} from ${name}?`}
      text={
        block.personal
          ? "The app itself stays as it is."
          : block.kind === "external"
            ? `It disappears for everyone in ${name}. The app itself stays as it is.`
            : `It disappears for everyone in ${name}. Its records stay, and are there again when you add it back.`
      }
      action="Remove"
      destructive
      close={closeOverlay}
      onConfirm={() => {
        removeBlock(block.id);
        leaveBlock(block.id);
      }}
    />
  );
}
