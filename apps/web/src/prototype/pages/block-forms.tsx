// PROTOTYPE ONLY. The windows that add an app by its web address, change a block and remove one,
// as in the live app. The catalogue in overlays.tsx leads to the first of them.
import { useId, useState } from "react";

import { cn } from "@/lib/utils";

import type { Block } from "../data";
import {
  addOwnBlock,
  closeOverlay,
  detailsOf,
  editBlock,
  go,
  removeBlock,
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
import { paletteProps } from "../shared/identity";
import type { BlockDetails } from "../state";

const FRESH: BlockDetails = { name: "", address: "", hue: 250, glyph: null };

type Problem = "name" | "address";

/** An address someone can open, without a secret in it. */
function check({ name, address }: BlockDetails): Problem | undefined {
  if (!name.trim() || name.trim().length > 100) return "name";
  const url = URL.parse(address.trim());
  const web = url && /^https?:$/.test(url.protocol) && url.hostname && !url.username;
  return web && !url.password ? undefined : "address";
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
      const wrong = check(details);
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
}: ReturnType<typeof useBlockForm>["fields"]) {
  const id = useId();
  const Glyph = GLYPHS.find((entry) => entry.id === glyph)?.icon;
  const letter = (Array.from(name.trim())[0] ?? "A").toUpperCase();
  return (
    <>
      <div className="flex items-end gap-3">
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
        <TextField
          label="Name"
          placeholder="CRM"
          value={name}
          onChange={(next) => change({ name: next })}
          error={problem === "name" && "Use 1 to 100 characters."}
          autoFocus
        />
      </div>
      <TextField
        label="Web address"
        type="url"
        placeholder="https://crm.example.com"
        value={address}
        onChange={(next) => change({ address: next })}
        hint="Everyone signs in there with their own account."
        error={
          problem === "address" &&
          "Use a web address that starts with http:// or https://, without a username or password."
        }
      />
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
            <span aria-hidden className={cn("tile", PICKED_COLOUR)} {...paletteProps(paint.hue)} />
          </Choice>
        ))}
      </Choices>
    </>
  );
}

export function AddBlock() {
  const { workspace } = useWorkspace();
  const starting = usePlace().kind === "start";
  const form = useBlockForm(FRESH, (details) => {
    const id = addOwnBlock(details);
    // Whoever is getting started has another step there.
    if (starting) closeOverlay();
    else go(`b/${id}`);
  });
  return (
    <FormWindow
      title="Add a block"
      description={`Everyone in ${workspace.name} will see it.`}
      submit="Add block"
      close={closeOverlay}
      onSubmit={form.onSubmit}
    >
      <BlockFields {...form.fields} />
    </FormWindow>
  );
}

export function EditBlock({ block }: { block: Block }) {
  const { workspace } = useWorkspace();
  const form = useBlockForm(detailsOf(block), (details) => {
    editBlock(block.id, details);
    closeOverlay();
  });
  return (
    <FormWindow
      title="Edit block"
      description={`Everyone in ${workspace.name} sees what you save.`}
      submit="Save"
      close={closeOverlay}
      onSubmit={form.onSubmit}
    >
      <BlockFields {...form.fields} />
    </FormWindow>
  );
}

export function RemoveBlock({ block }: { block: Block }) {
  const { workspace } = useWorkspace();
  const { name } = workspace;
  return (
    <Question
      title={`Remove ${block.name} from ${name}?`}
      text={
        block.kind === "external"
          ? `It disappears for everyone in ${name}. The app itself stays as it is.`
          : `It disappears for everyone in ${name}. Its records stay, and are there again when you add it back.`
      }
      action="Remove"
      destructive
      close={closeOverlay}
      onConfirm={() => removeBlock(block.id)}
    />
  );
}
