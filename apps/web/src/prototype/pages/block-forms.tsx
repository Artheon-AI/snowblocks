// PROTOTYPE ONLY. The windows that add an app by its address, change a block, give it to everyone
// and remove one. The plus in add-window.tsx leads to the first two.
import { useId, useState } from "react";

import { cn } from "@/lib/utils";

import { addressFrom, appOf, type App } from "../apps";
import type { Block } from "../data";
import {
  addApp,
  addOwnApp,
  closeOverlay,
  detailsOf,
  editBlock,
  go,
  leaveBlock,
  removeBlock,
  shareBlock,
  useManages,
  usePlace,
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
import type { BlockDetails } from "../state";
import { InputGroup, InputGroupAddon, InputGroupInput, InputGroupText } from "../ui/input-group";
import { Segmented } from "./settings-parts";

const FRESH: BlockDetails = { name: "", address: "", hue: 250, glyph: null };

type Problem = "name" | "address";

const NAME_PROBLEM = "Use 1 to 100 characters.";
const ADDRESS_PROBLEM =
  "Use a web address that starts with http:// or https://, without a username or password.";

/** An address someone can open, without a secret in it. */
function opens(address: string): boolean {
  const url = URL.parse(address.trim());
  return (
    !!url && /^https?:$/.test(url.protocol) && !!url.hostname && !url.username && !url.password
  );
}

/** What a known app came with is fine as it is, even an address with a scheme of its own. */
function check({ name, address }: BlockDetails, start: BlockDetails): Problem | undefined {
  if (!name.trim() || name.trim().length > 100) return "name";
  return opens(address) || (address !== "" && address === start.address) ? undefined : "address";
}

/** Who gets an app: everyone here, or whoever adds it. Only an Owner or Admin is asked. */
export function Audience({
  personal,
  onChange,
}: {
  personal: boolean;
  onChange: (personal: boolean) => void;
}) {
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
function AudienceField(props: { personal: boolean; onChange: (personal: boolean) => void }) {
  return (
    <div className="flex flex-col gap-(--space-1-5)">
      <span className="font-medium">Add it for</span>
      <Audience {...props} />
    </div>
  );
}

function useBlockForm(start: BlockDetails, save: (it: BlockDetails) => void) {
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
      const wrong = check(details, start);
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
}: ReturnType<typeof useBlockForm>["fields"] & {
  /** A known app has its logo, so there is no icon to pick. */
  app?: App | undefined;
  personal?: boolean;
}) {
  const id = useId();
  const Glyph = GLYPHS.find((entry) => entry.id === glyph)?.icon;
  const letter = (Array.from(name.trim())[0] ?? "A").toUpperCase();
  return (
    <>
      <div className="flex items-end gap-3">
        {app ? (
          <AppIcon app={app} className={cn("size-(--ctl-lg)", problem === "name" && "mb-6")} />
        ) : (
          <span
            aria-hidden
            className={cn(
              "tile grid size-(--ctl-lg) shrink-0 place-items-center rounded-(--r-panel) text-base font-semibold [&_svg]:size-[1.125rem]",
              problem === "name" && "mb-6",
            )}
            {...paletteProps(hue)}
          >
            {Glyph ? <Glyph /> : letter}
          </span>
        )}
        <TextField
          label="Name"
          placeholder="CRM"
          value={name}
          onChange={(next) => change({ name: next })}
          error={problem === "name" && NAME_PROBLEM}
          autoFocus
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
      {!app && (
        <>
          <Choices legend="Icon">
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
        </>
      )}
    </>
  );
}

/** Any app that is not in the list. `name` is what someone searched for. */
export function AddOwnApp({
  name = "",
  personal: preset = false,
  close = closeOverlay,
  added,
  save,
}: {
  name?: string;
  personal?: boolean;
  close?: () => void;
  /** Another window opened this one and goes on from here. */
  added?: (name: string) => void;
  /** Keeps it for later instead of adding it now, for everyone. */
  save?: (details: BlockDetails) => void;
}) {
  const { workspace } = useWorkspace();
  const manages = useManages();
  const starting = usePlace().kind === "start";
  const [justMe, setJustMe] = useState(preset);
  const personal = !manages || justMe;
  const fresh = { ...FRESH, name: name.charAt(0).toUpperCase() + name.slice(1) };
  const form = useBlockForm(fresh, (details) => {
    if (save) return save(details);
    const id = addOwnApp(details, personal);
    // Whoever is getting started has another step there.
    if (added) {
      added(details.name);
      close();
    } else if (starting) closeOverlay();
    else go(`b/${id}`);
  });
  return (
    <FormWindow
      title="Add your own app"
      description={
        personal ? "Only you will see it." : `Everyone in ${workspace.name} will see it.`
      }
      submit="Add app"
      close={close}
      onSubmit={form.onSubmit}
    >
      <BlockFields {...form.fields} personal={personal} />
      {manages && !save && <AudienceField personal={justMe} onChange={setJustMe} />}
    </FormWindow>
  );
}

const CLOUD = "cloud";

/** A known app whose address differs per customer. It asks for that part and shows the whole. */
export function AddApp({
  app,
  personal: preset = false,
  close = closeOverlay,
  done,
  address: known = "",
  save,
}: {
  app: App;
  personal?: boolean;
  close?: () => void;
  /** The app was added. */
  done?: () => void;
  /** What was filled in before. */
  address?: string | undefined;
  /** Keeps the address for later instead of adding the app now, for everyone. */
  save?: (address: string) => void;
}) {
  const id = useId();
  const { workspace } = useWorkspace();
  const manages = useManages();
  const [justMe, setJustMe] = useState(preset);
  const personal = !manages || justMe;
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
  return (
    <FormWindow
      title={`Add ${app.name}`}
      description={
        personal ? "Only you will see it." : `Everyone in ${workspace.name} will see it.`
      }
      submit={`Add ${app.name}`}
      close={close}
      onSubmit={() => {
        setTried(true);
        if (!address) return;
        if (save) save(address);
        else addApp(app, { personal, address });
        done?.();
        close();
      }}
    >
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
      {cloud ? (
        <div className="flex flex-col gap-(--space-1-5)">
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
          placeholder={`https://${app.id}.example.com`}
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
      <div className="flex items-center gap-3 rounded-lg bg-(--wash) px-(--space-3) py-(--space-2-5)">
        <AppIcon app={app} />
        <div className="min-w-0">
          <p className="font-medium">{app.name}</p>
          <p
            className={cn(
              "font-mono text-xs wrap-anywhere",
              address ? "text-text-2" : "text-text-3",
            )}
            aria-live="polite"
          >
            {address ??
              (cloud ? `https://${ask.placeholder}${ask.after}` : `https://${app.id}.example.com`)}
          </p>
        </div>
      </div>
      {manages && !save && <AudienceField personal={justMe} onChange={setJustMe} />}
    </FormWindow>
  );
}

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
      description={
        personal ? "Only you see it." : `Everyone in ${workspace.name} sees what you save.`
      }
      submit="Save"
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
          ? "Only you have it here. The app itself stays as it is."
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
