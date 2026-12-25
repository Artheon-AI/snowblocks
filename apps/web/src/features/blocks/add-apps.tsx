import { Dialog } from "@base-ui/react/dialog";
import type { components } from "@snowblocks/api-client";
import { Check, Plus } from "lucide-react";
import { useState } from "react";

import { Alert } from "@/components/form-window";
import { Segmented } from "@/components/segmented";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { Problem } from "@/sync/types";
import { useAdding, type Adding, type Offer } from "./adding";
import { AddressForm, AppForm } from "./app-forms";
import type { App } from "./apps";
import { BlockMark } from "./block-mark";
import { Grid, HereTile, SearchField, ShelfPage, ShelfWindow, Tile, usePlace } from "./shelf";
import type { WorkspaceBlocks } from "./use-blocks";

/** A form in the place of the list. Which one is settled when it opens. */
type Form =
  | { kind: "own"; name: string }
  | { kind: "address"; app: App }
  | { kind: "another"; app: App };

const pick = (id: string) => `[data-scroll] [data-pick="${id}"]`;

/** Where people tick the apps they use, and add all of them with one button. */
export function AddApps({
  title,
  workspace,
  list,
  close,
  pending,
  setPending,
  finalFocus,
}: {
  /** What the window is called where it was opened. */
  title: string;
  workspace: components["schemas"]["Workspace"];
  list: WorkspaceBlocks;
  close: () => void;
  /** The window stays open while a request is on its way. */
  pending: boolean;
  setPending: (pending: boolean) => void;
  finalFocus: () => HTMLElement | false | null;
}) {
  const [query, search] = useState("");
  const words = query.trim();
  const adding = useAdding({ list, role: workspace.role, words, setPending, close });
  const { chosen, offers, off, personal, names, paint } = adding;
  const [form, setForm] = useState<Form>();
  const place = usePlace();
  function show(form: Form, focus: string) {
    place.leave(focus);
    setForm(form);
  }
  const back = () => setForm(undefined);
  /** Back to the list, with the keyboard on what the form made. */
  function made(id: string) {
    search("");
    place.lead(pick(id));
    back();
  }
  function press(offer: Offer) {
    const { id, app, state } = offer;
    if (pending) return;
    if (app && state === "again") show({ kind: "another", app }, pick(id));
    else if (app && adding.asks(offer)) show({ kind: "address", app }, pick(id));
    else adding.toggle(id);
  }

  function page() {
    if (form?.kind === "address")
      return (
        <AddressForm
          app={form.app}
          known={adding.addresses[form.app.id]}
          back={back}
          done={(address) => {
            adding.tickAt(form.app, address);
            back();
          }}
        />
      );
    if (form?.kind === "another") {
      const { app } = form;
      return (
        <AppForm
          title={`Add another ${app.name}`}
          start={{ ...adding.suggestion(app), glyph: "logo" }}
          app={app}
          personal={personal}
          taken={names}
          back={back}
          done={(wanted, first) => made(adding.tickMade(wanted, app, first))}
        />
      );
    }
    if (form) {
      const name = form.name.charAt(0).toUpperCase() + form.name.slice(1);
      return (
        <AppForm
          title="Add your own app"
          start={{ name, destination: "", paint, glyph: null }}
          personal={personal}
          back={back}
          done={(wanted, first) => made(adding.tickMade(wanted, undefined, first))}
        />
      );
    }
    const addOwn = (name: string) => show({ kind: "own", name }, "[data-own]");
    return (
      <ShelfPage
        key="list"
        place={place}
        title={title}
        about="Open the apps you already use from here. They open outside Snowblocks."
        top={
          <>
            {off.length > 0 && <OffRail {...{ off, adding, press, pending }} />}
            <SearchField
              {...{ search }}
              words={query}
              addOwn={() => addOwn(offers.length ? "" : words)}
              disabled={pending}
            />
          </>
        }
        foot={<Foot {...{ adding, pending, workspace }} />}
      >
        {offers.length ? (
          <Grid label="Apps">
            {offers.map((offer) => (
              <OfferTile key={offer.id} {...{ offer, adding, press, pending }} />
            ))}
          </Grid>
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-4 px-6 text-center">
            <div className="flex max-w-sm flex-col gap-2">
              <p role="status" className="font-semibold wrap-anywhere">
                No app called “{words}” here
              </p>
              <p className="text-text-2">Add it yourself. All it takes is its address.</p>
            </div>
            <Button
              variant="outline"
              data-own
              className="max-w-full max-sm:h-11"
              onClick={() => addOwn(words)}
            >
              <Plus />
              <span className="truncate">Add {words}</span>
            </Button>
          </div>
        )}
        <p role="status" className="sr-only">
          {chosen.length} ticked
        </p>
      </ShelfPage>
    );
  }
  return (
    <ShelfWindow isForm={!!form} finalFocus={finalFocus}>
      {page()}
    </ShelfWindow>
  );
}

type Pressing = { adding: Adding; press: (offer: Offer) => void; pending: boolean };

function OfferTile({ offer, adding, press, pending }: Pressing & { offer: Offer }) {
  const { id, name, short, picture, state } = offer;
  const face = {
    name: short,
    picture: (
      <BlockMark
        block={picture}
        className="size-(--shelf-logo) rounded-(--shelf-r) text-(length:--shelf-letter) [--plate-zoom:1] [&_svg]:size-[45%]"
      />
    ),
  };
  if (state === "here") return <HereTile {...face} />;
  const again = `Add another ${name}`;
  const ticked = adding.isTicked(id);
  return (
    <Tile
      {...face}
      data-pick={id}
      aria-disabled={pending || adding.problems[id] === "unknown" || undefined}
      onClick={() => press(offer)}
      {...(state === "again"
        ? { mark: "again", title: again, "aria-label": again }
        : {
            ...{ mark: ticked ? "tick" : "untick", title: name, "aria-label": short },
            ...{ role: "checkbox", "aria-checked": ticked },
          })}
    />
  );
}

/** What this person took off their rail. */
function OffRail({ off, adding, press, pending }: Pressing & { off: Offer[] }) {
  return (
    <section
      aria-labelledby="off-rail"
      className="flex max-h-[30dvh] min-w-0 flex-wrap items-center gap-(--space-2) overflow-y-auto pb-(--space-3)"
    >
      <h3 id="off-rail" className="mr-1 text-text-2">
        Off your rail
      </h3>
      {off.map((offer) => {
        const { id, name, picture } = offer;
        const ticked = adding.isTicked(id);
        return (
          <button
            key={id}
            type="button"
            role="checkbox"
            aria-checked={ticked}
            aria-disabled={pending || undefined}
            aria-label={name}
            title={name}
            data-tile
            onClick={() => press(offer)}
            className="flex h-11 max-w-full items-center gap-2 rounded-lg border border-hair-2 pr-2 pl-1 -outline-offset-2 hover:bg-(--wash-hover) active:bg-(--wash-press) aria-checked:bg-(--wash-on) aria-disabled:pointer-events-none sm:h-(--ctl)"
          >
            <BlockMark
              block={picture}
              className="size-6 rounded-md text-xs [--plate-zoom:1.24] [&_svg]:size-[58%]"
            />
            <span className="truncate font-medium">{name}</span>
            <span
              aria-hidden
              className={cn(
                "grid size-4 shrink-0 place-items-center rounded-sm [&_svg]:size-3 [&_svg]:[stroke-width:2.5]",
                ticked ? "bg-acc-fill text-on-acc" : "border border-hair-3 text-transparent",
              )}
            >
              <Check />
            </span>
          </button>
        );
      })}
    </section>
  );
}

const listed = new Intl.ListFormat("en");
const reasons: Partial<Record<Problem, string>> = {
  app_unavailable: "This Snowblocks does not offer it.",
  invalid_name: "Its name was not accepted.",
  invalid_destination: "Its address was not accepted.",
};

/** What became of the last press, who gets what is ticked, and the button that adds it. */
function Foot({
  adding,
  pending,
  workspace: { name },
}: Pick<Pressing, "adding" | "pending"> & { workspace: { name: string } }) {
  const { chosen, personal, setPersonal, problems, lost, already, added, skipped, forbidden } =
    adding;
  // Whoever was asked when the window opened stays asked, so that they can still decide.
  const [asked, setAsked] = useState(adding.manages);
  if (adding.manages && !asked) setAsked(true);
  const unlucky = chosen.filter(({ id }) => problems[id] && problems[id] !== "unknown");
  const refused = unlucky.filter(({ id }) => problems[id] !== "forbidden");
  const waiting = chosen.filter((one) => skipped.includes(one.id) && !lost.includes(one));
  const noRole = forbidden || (!personal && unlucky.length > refused.length);
  const namesOf = (offers: Offer[]) => listed.format(offers.map((offer) => offer.name));
  const wasNot = (offers: Offer[]) => `${namesOf(offers)} ${offers.length > 1 ? "were" : "was"}`;
  const things = chosen.some((offer) => "back" in offer) ? "block" : "app";
  const { length: count } = chosen;
  const says = noRole || [added, already, unlucky, lost, waiting].some(({ length }) => length);
  return (
    <>
      {!pending && says && (
        <div className="flex max-h-[30dvh] w-full flex-col gap-1 overflow-y-auto pb-1">
          {added.length > 0 && <p role="status">Added {listed.format(added)}.</p>}
          {already.length > 0 && (
            <p role="status">
              {namesOf(already)} {already.length > 1 ? "are" : "is"} here already.
            </p>
          )}
          {noRole && <Alert>Only the Owner and Admins can add apps for everyone in {name}.</Alert>}
          {refused.map((offer) => {
            const problem = problems[offer.id]!;
            return (
              <Alert key={offer.id}>
                {problem === "restored"
                  ? `${name} was restored to an earlier state, and ${offer.name} is not there. Check it and add it again.`
                  : `${offer.name} was not added. ${reasons[problem] ?? `${name} did not accept it. Check your access and try again.`}`}
              </Alert>
            );
          })}
          {lost.length > 0 && (
            <Alert>
              Could not confirm that {wasNot(lost)} added. Try again.{" "}
              {lost.length > 1 ? "They" : "It"} won’t be added twice.
            </Alert>
          )}
          {waiting.length > 0 && <p>{wasNot(waiting)} not added yet.</p>}
        </div>
      )}
      {asked && (
        <fieldset className="flex items-center gap-2.5 max-sm:w-full max-sm:justify-between">
          <legend className="sr-only">Add apps for</legend>
          <span aria-hidden className="whitespace-nowrap text-text-2">
            Add apps for
          </span>
          <Segmented
            name="audience"
            options={[
              ["everyone", "Everyone"],
              ["me", "Just me"],
            ]}
            now={personal ? "me" : "everyone"}
            // One without an answer goes to whoever it was meant for.
            disabled={pending || lost.length > 0}
            set={(next) => setPersonal(next === "me")}
          />
        </fieldset>
      )}
      <span className="ml-auto flex gap-2 max-sm:w-full max-sm:*:flex-1">
        <Dialog.Close
          disabled={pending}
          render={<Button variant="outline" className="max-sm:h-11" />}
        >
          Cancel
        </Dialog.Close>
        <Button
          className="tabular-nums max-sm:h-11"
          disabled={pending || !count || forbidden}
          focusableWhenDisabled={pending}
          onClick={adding.add}
        >
          {pending
            ? "Adding…"
            : lost.length
              ? "Try again"
              : `Add ${count ? `${String(count)} ` : ""}${things}${count === 1 ? "" : "s"}`}
        </Button>
      </span>
    </>
  );
}
