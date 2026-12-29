// PROTOTYPE ONLY. A deal on the board, with everything written out: the company, the value and the
// monthly amount, the contacts, the next step, the owner, the expected close and the days in the
// stage. What a card shows can be chosen for each view.
import {
  ArrowRight,
  CircleCheck,
  CircleX,
  Clock,
  ListPlus,
  MoreHorizontal,
  Pause,
  Play,
  RotateCcw,
  Trash2,
  UserRound,
} from "lucide-react";
import { useState, type ReactNode, type SyntheticEvent } from "react";

import { cn } from "@/lib/utils";

import { useDevice } from "../../nav";
import { useProto } from "../../state";
import { Button } from "../../ui/button";
import { Checkbox } from "../../ui/checkbox";
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from "../../ui/context-menu";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "../../ui/dropdown-menu";
import {
  addLine,
  askNext,
  deleteAll,
  lineOf,
  moveDeals,
  openWindow,
  setLine,
  told,
  useAsking,
} from "./actions";
import { dayLabel, fullDate } from "./dates";
import { daysInStage, isPaused, nextStep, type Row } from "./derive";
import { Due, NoStep, Show, Tick } from "./fields";
import { Dot, firstName, MemberMark, RecordMark } from "./marks";
import {
  blank,
  isOpen,
  pauseDeal,
  recordIn,
  setField,
  stageOf,
  useCrm,
  type Data,
  type Rec,
} from "./model";
import { memberChoices } from "./pickers";
import { moneyInWords } from "./money";
import { OpenItems } from "./open-items";
import { BesideButton } from "../../shared/beside-button";
import { currencyIn, euro, fieldAt, fieldsOf, isMoney, price, total } from "./schema";
import { StepInput } from "./step-input";

/** "Halden Robotics, pilot" says the company twice beside its logo, so the card splits it. */
export function dealNames(
  data: Data,
  rec: Rec,
): { company: Rec | undefined; title: string; rest: string } {
  const company = recordIn(data, String(rec.values.company ?? ""));
  if (!company) return { company, title: rec.name, rest: "" };
  const rest = rec.name.startsWith(company.name)
    ? rec.name.slice(company.name.length).replace(/^[\s,:]+/, "")
    : rec.name;
  return { company, title: company.name, rest: rest.charAt(0).toUpperCase() + rest.slice(1) };
}

// ---------------------------------------------------------------- what a card shows

/** What a card shows until somebody chooses. */
export const USUAL = ["value", "step", "contacts", "close", "owner", "days"];
/** These have a place of their own on the card. Any other field is a line with its name. */
const PLACED = new Set(USUAL);
const NEVER = new Set([
  "name",
  "stage",
  "company",
  "lostReason",
  "lostNote",
  "lostIn",
  "tryAgain",
  "closed",
  "pausedUntil",
]);

export const cardChoices = (data: Data) =>
  fieldsOf(data, "deal").filter((field) => !NEVER.has(field.id));

// ---------------------------------------------------------------- what can be done with it

/** For the content of a menu, behind the three dots of a card or under a right press on it. */
function DealActions({ rec, onStep }: { rec: Rec; onStep: () => void }) {
  const data = useCrm();
  const open = isOpen(data, rec);
  const paused = isPaused(rec);
  const { stages } = data.config.all;
  return (
    <>
      <DropdownMenuGroup>
        <OpenItems of={rec.ref} />
      </DropdownMenuGroup>
      <DropdownMenuSeparator data-changes />
      <DropdownMenuGroup data-changes>
        {open && !paused && (
          <DropdownMenuItem onClick={onStep}>
            <ListPlus />
            {nextStep(data, rec.ref) ? "Change the next step" : "Add the next step"}
          </DropdownMenuItem>
        )}
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>
            <ArrowRight />
            Move to
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="w-44">
            <DropdownMenuGroup>
              {stages
                .filter((stage) => !stage.end && stage.id !== rec.values.stage)
                .map((stage) => (
                  <DropdownMenuItem key={stage.id} onClick={() => moveDeals([rec.ref], stage.id)}>
                    <Dot tone={stage.tone} className="mx-1" />
                    {stage.name}
                  </DropdownMenuItem>
                ))}
            </DropdownMenuGroup>
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>
            <UserRound />
            Owner
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="w-48">
            <DropdownMenuGroup>
              {memberChoices().map((choice) => (
                <DropdownMenuItem
                  key={choice.id}
                  onClick={() =>
                    told(
                      `${firstName(choice.id)} owns ${rec.name} now`,
                      setField(rec.ref, "owner", choice.id),
                    )
                  }
                >
                  {choice.mark}
                  {choice.name}
                </DropdownMenuItem>
              ))}
            </DropdownMenuGroup>
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        {open &&
          (paused ? (
            <DropdownMenuItem
              onClick={() => told(`${rec.name} is no longer paused`, pauseDeal(rec.ref, null))}
            >
              <Play />
              Resume
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem onClick={() => openWindow("pause", { refs: [rec.ref] })}>
              <Pause />
              Pause
            </DropdownMenuItem>
          ))}
      </DropdownMenuGroup>
      <DropdownMenuSeparator data-changes />
      {open && (
        <DropdownMenuGroup data-changes>
          {stages
            .filter((stage) => stage.end)
            .map((stage) => (
              <DropdownMenuItem key={stage.id} onClick={() => moveDeals([rec.ref], stage.id)}>
                {stage.end === "won" ? <CircleCheck /> : <CircleX />}
                {stage.name}
              </DropdownMenuItem>
            ))}
          <DropdownMenuSeparator />
        </DropdownMenuGroup>
      )}
      <DropdownMenuItem data-changes variant="destructive" onClick={() => deleteAll([rec.ref])}>
        <Trash2 />
        Delete
      </DropdownMenuItem>
    </>
  );
}

const MENU = "w-52 [&_svg]:text-icon";
/** A menu belongs to its card, which must not take a press in it for one of its own. */
const APART = {
  onClick: (event: SyntheticEvent) => event.stopPropagation(),
  onPointerDown: (event: SyntheticEvent) => event.stopPropagation(),
  onKeyDown: (event: SyntheticEvent) => event.stopPropagation(),
};

function DealMenu({ rec, onStep }: { rec: Rec; onStep: () => void }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <button
            type="button"
            aria-label={`More for ${rec.name}`}
            className="grid size-(--ctl-xs) shrink-0 place-items-center rounded-md text-icon outline-none hover:bg-(--wash-on) hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring aria-expanded:bg-(--wash-on)"
          />
        }
        onClick={(event) => event.stopPropagation()}
      >
        <MoreHorizontal className="size-4" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className={MENU} {...APART}>
        <DealActions rec={rec} onStep={onStep} />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// ---------------------------------------------------------------- the card

/** The card has the keyboard once its side view was opened, so the arrows go on from it. */
export const focusCard = (button: HTMLElement) =>
  button.closest<HTMLElement>("[data-card]")?.focus({ preventScroll: true });

/** Only what the pointer is over shows its tools. A finger has no such thing, so there they stay. */
const TOOLS =
  "opacity-0 group-focus-within/card:opacity-100 group-hover/card:opacity-100 has-aria-expanded:opacity-100 pointer-coarse:opacity-100 max-sm:opacity-100";
const AWAY =
  "pointer-fine:sm:group-focus-within/card:opacity-0 pointer-fine:sm:group-hover/card:opacity-0";

function Days({ data, rec }: { data: Data; rec: Rec }) {
  const days = daysInStage(rec);
  const stage = stageOf(data, rec.values.stage);
  const slow = days > (stage?.target ?? Infinity);
  return (
    <span
      title={`${days === 0 ? "Moved here today" : `${String(days)} ${days === 1 ? "day" : "days"} in ${stage?.name ?? "this stage"}`}${slow ? `, the target is ${String(stage?.target)}` : ""}`}
      className={cn(
        "flex shrink-0 items-center gap-1 text-xs tabular-nums",
        slow ? "text-(--yellow)" : "text-text-3",
      )}
    >
      <Clock className="size-3" aria-hidden />
      {days === 0 ? "Today" : `${String(days)} d`}
    </span>
  );
}

export function DealCard({
  row,
  fields: shown = USUAL,
  ticked = false,
  ticking = false,
  onTick,
}: {
  row: Row;
  /** What the view shows, or nothing for the usual. */
  fields?: string[] | undefined;
  ticked?: boolean;
  /** Something is ticked, so every card shows its box. */
  ticking?: boolean;
  onTick?: () => void;
}) {
  const data = useCrm();
  const phone = useDevice() === "phone";
  const beside = useProto((s) => s.peek === row.rec.ref);
  const [writing, setWriting] = useState(false);
  const asked = useAsking(row.rec.ref, "card");
  const { rec } = row;
  const { company, title, rest } = dealNames(data, rec);
  const step = nextStep(data, rec.ref);
  const stage = stageOf(data, rec.values.stage);
  const paused = isPaused(rec);
  const value = rec.values.value;
  const has = (id: string) => shown.includes(id);
  const contacts = (Array.isArray(rec.values.contacts) ? rec.values.contacts : []).flatMap(
    (ref) => recordIn(data, ref)?.name ?? [],
  );
  const more = shown.flatMap((id) => {
    const field = PLACED.has(id) ? undefined : fieldAt(data, "deal", id);
    return field ? [field] : [];
  });
  const closeStep = () => {
    setWriting(false);
    if (asked) askNext(null);
  };
  const before = rec.lostBefore;
  const names = "line-clamp-2 text-pretty wrap-break-word";
  const monthly = has("value") && isMoney(value) ? value.monthly : 0;
  return (
    <ContextMenu>
      <ContextMenuTrigger
        // As wide as the card, whose padding is a part of it.
        className={cn(
          "-m-(--space-2-5) flex flex-col gap-(--space-2) p-(--space-2-5)",
          paused && "text-text-2",
        )}
        // A finger that rests on a card picks it up, and has the button for this.
        onTouchStart={(event) => event.preventBaseUIHandler()}
      >
        <div className="flex items-start gap-2">
          <span className="relative grid size-5 shrink-0 place-items-center">
            <span
              className={cn(
                "col-start-1 row-start-1",
                onTick &&
                  (ticked || ticking
                    ? "opacity-0"
                    : "group-hover/card:opacity-0 pointer-coarse:opacity-100"),
                paused && "opacity-60",
              )}
            >
              <RecordMark rec={company ?? rec} />
            </span>
            {onTick && (
              <span
                className={cn(
                  "absolute inset-0 grid place-items-center",
                  !ticked &&
                    !ticking &&
                    "opacity-0 group-hover/card:opacity-100 has-focus-visible:opacity-100 pointer-coarse:hidden",
                )}
              >
                <Checkbox
                  checked={ticked}
                  tabIndex={-1}
                  aria-label={`Select ${rec.name}`}
                  onClick={(event) => event.stopPropagation()}
                  onCheckedChange={onTick}
                />
              </span>
            )}
          </span>
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="flex items-start gap-2">
              <span className={cn("min-w-0 flex-1 leading-5 font-medium", names)} title={title}>
                {title}
              </span>
              {has("value") && total(value) > 0 && (
                <span className="shrink-0 leading-5 tabular-nums" title={moneyInWords(value)}>
                  {price(value)}
                </span>
              )}
            </span>
            {/* What does not fit beside the rest of the name stands under it. */}
            <span
              className={cn(
                "flex min-h-5 flex-wrap items-start gap-x-2",
                !rest && !monthly && "sm:pointer-fine:-mt-5",
              )}
            >
              {rest && (
                <span className={cn("min-w-0 grow text-text-2", names)} title={rest}>
                  {rest}
                </span>
              )}
              <span className="relative ml-auto flex h-5 shrink-0 items-center justify-end">
                {monthly > 0 && (
                  <span className={cn("text-xs text-text-3 tabular-nums", AWAY)}>
                    {euro(monthly, currencyIn(value))} a month
                  </span>
                )}
                <span
                  className={cn(
                    "absolute -right-1.5 flex rounded-md bg-card group-data-on/card:bg-(--card-hover) group-data-ticked/card:bg-(--card-hover) pointer-coarse:static pointer-coarse:-mr-1.5 pointer-coarse:ml-1 pointer-coarse:bg-transparent max-sm:static max-sm:bg-transparent max-sm:-mr-1.5 max-sm:ml-1",
                    TOOLS,
                  )}
                >
                  {!phone && (
                    <BesideButton of={rec.ref} name={rec.name} open={beside} onOpen={focusCard} />
                  )}
                  <DealMenu rec={rec} onStep={() => setWriting(true)} />
                </span>
              </span>
            </span>
          </span>
        </div>
        {has("contacts") && contacts.length > 0 && (
          <p className="flex items-start gap-2 text-text-2" title={contacts.join(", ")}>
            <UserRound className="mx-[3px] mt-[3px] size-3.5 shrink-0 text-icon" aria-hidden />
            <span className={cn("min-w-0 flex-1", names)}>{contacts.join(", ")}</span>
          </p>
        )}
        {more.length > 0 && (
          <dl className="flex flex-col gap-0.5">
            {more.map((field) => {
              const shownValue = <Show data={data} row={row} path={field.id} field={field} plain />;
              return (
                <div key={field.id} className="flex min-w-0 justify-between gap-3">
                  <dt className="shrink-0 text-text-3">{field.name}</dt>
                  <dd className="flex min-w-0 items-center text-right">{shownValue}</dd>
                </div>
              );
            })}
          </dl>
        )}
        {before && !stage?.end && (
          <p className="flex items-start gap-2 text-text-2">
            <RotateCcw className="mx-1 mt-[3px] size-3 shrink-0 text-icon" aria-hidden />
            <span className="line-clamp-2">
              Lost before{before.reason ? `: ${before.reason.toLowerCase()}` : ""}
            </span>
          </p>
        )}
        {stage?.end ? (
          <Ended data={data} rec={rec} />
        ) : writing || (asked && !step) ? (
          <StepInput
            start={writing && step ? lineOf(step.title, step.due) : ""}
            label={asked ? `What comes next for ${rec.name}` : `Next step for ${rec.name}`}
            placeholder={asked ? "What comes next?" : "Send proposal, Friday"}
            onSave={(line) =>
              step
                ? setLine(step.id, line)
                : void addLine(line, [rec.ref], String(rec.values.owner ?? ""))
            }
            onClose={closeStep}
            className="-mx-1"
          />
        ) : paused ? (
          <p className="relative flex min-h-6 items-center gap-2 text-text-2">
            <Pause className="mx-[3px] size-3.5 shrink-0 text-icon" aria-hidden />
            <span className="truncate">
              Paused until {dayLabel(String(rec.values.pausedUntil))}
            </span>
            <Button
              variant="ghost"
              size="xs"
              className={cn("absolute -right-1.5 bg-card", TOOLS)}
              onClick={(event) => {
                event.stopPropagation();
                told(`${rec.name} is no longer paused`, pauseDeal(rec.ref, null));
              }}
            >
              Resume
            </Button>
          </p>
        ) : (
          has("step") && (
            <div className="flex min-h-6 items-start gap-2 py-0.5">
              {step ? (
                <>
                  <Tick task={step} className="mx-0.5 mt-px" />
                  <button
                    type="button"
                    title={step.title}
                    onClick={(event) => {
                      event.stopPropagation();
                      setWriting(true);
                    }}
                    className={cn(
                      "min-w-0 flex-1 cursor-text rounded-sm text-left outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      names,
                    )}
                  >
                    {step.title}
                  </button>
                  <Due day={step.due} />
                </>
              ) : (
                <button
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation();
                    setWriting(true);
                  }}
                  className="flex min-w-0 flex-1 cursor-text rounded-sm px-0.5 text-left outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring [&:hover_*]:text-foreground"
                >
                  <NoStep className="gap-2.5" />
                </button>
              )}
            </div>
          )
        )}
        {!stage?.end && (has("owner") || has("close") || has("days")) && (
          <div className="flex h-5 items-center gap-2 text-xs text-text-2">
            {has("owner") && !blank(rec.values.owner) && (
              <span title={firstName(rec.values.owner)}>
                <MemberMark id={String(rec.values.owner)} />
              </span>
            )}
            {has("close") && typeof rec.values.close === "string" && (
              <span
                className="truncate tabular-nums"
                title={`Expected close: ${fullDate(rec.values.close)}`}
              >
                Closes {dayLabel(rec.values.close)}
              </span>
            )}
            {has("days") && (
              <span className="ml-auto">
                <Days data={data} rec={rec} />
              </span>
            )}
          </div>
        )}
      </ContextMenuTrigger>
      <ContextMenuContent className={MENU} {...APART}>
        <DealActions rec={rec} onStep={() => setWriting(true)} />
      </ContextMenuContent>
    </ContextMenu>
  );
}

/** In an open Won or Lost column: when it ended, and why. */
function Ended({ data, rec }: { data: Data; rec: Rec }): ReactNode {
  const { closed, lostReason, tryAgain } = rec.values;
  const lost = stageOf(data, rec.values.stage)?.end === "lost";
  const reason = data.config.all.lostReasons.find((entry) => entry.id === lostReason)?.name;
  return (
    <p className="flex min-h-5 items-baseline gap-2 text-text-2">
      <span className="min-w-0 flex-1 truncate">
        {lost ? (reason ?? "No reason") : `Won ${dayLabel(String(closed ?? "")).toLowerCase()}`}
      </span>
      {lost && (
        <span className="shrink-0 text-xs text-text-3">
          {typeof tryAgain === "string"
            ? `Again ${dayLabel(tryAgain)}`
            : dayLabel(String(closed ?? ""))}
        </span>
      )}
    </p>
  );
}
