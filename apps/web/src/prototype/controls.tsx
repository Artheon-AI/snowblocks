// PROTOTYPE ONLY. The chrome around the prototype: the device stage, the bar at the bottom
// and a panel with the states to look at the design in. It is dark and
// in the system font on purpose, so nobody mistakes it for the design.
import {
  Blocks,
  ChevronLeft,
  ChevronRight,
  Monitor,
  MoonStar,
  Play,
  RotateCcw,
  SlidersHorizontal,
  Smartphone,
  Sun,
  Tablet,
  X,
} from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { cn } from "@/lib/utils";

import {
  go,
  openOverlay,
  openSettings,
  showRail,
  simulateAgentEdit,
  simulateArrival,
  switchWorkspace,
} from "./nav";
import { nameWorkspace, restartFirstRun } from "./pages/start-model";
import {
  Artwork,
  sources,
  direction,
  treatments,
  iconTweaks,
  noticeFor,
  paintOf,
  paints,
} from "./artwork";
import { iconSuite } from "./data";
import { store, useProto } from "./state";
import { setTweak, tweaksFor, useDark, useTweak, type TweakDef } from "./tweaks";

const DEVICES = {
  desktop: { width: 0, height: 0, label: "Desktop", icon: Monitor },
  tablet: { width: 820, height: 1180, label: "Tablet", icon: Tablet },
  phone: { width: 390, height: 844, label: "Phone", icon: Smartphone },
} as const;

export function Stage({ inline }: { inline?: ReactNode }) {
  const panel = useProto((s) => s.panel);
  return (
    <div className="flex h-dvh flex-col bg-neutral-950 text-[13px] text-neutral-200 [color-scheme:dark]">
      <div className="flex min-h-0 flex-1">
        <DeviceStage inline={inline} />
        {panel && (
          <div className="proto-chrome dark flex max-sm:absolute max-sm:inset-y-0 max-sm:right-0 max-sm:bottom-11 max-sm:z-50">
            {panel === "icons" ? <IconsPanel /> : <StatesPanel />}
          </div>
        )}
      </div>
      <div className="proto-chrome dark">
        <PrototypeBar />
      </div>
    </div>
  );
}

/**
 * The app in an iframe, full size on desktop and inside a device outline otherwise. Where frames
 * are not allowed (the desktop host forbids them) the app is drawn in place instead.
 */
function DeviceStage({ inline }: { inline?: ReactNode }) {
  const device = useTweak("device") as keyof typeof DEVICES;
  const size = DEVICES[device] ?? DEVICES.desktop;
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const framed = size.width > 0;

  useEffect(() => {
    const element = box.current;
    if (!element || !framed) return;
    const fit = () => {
      const pad = 48;
      setScale(
        Math.min(
          1,
          (element.clientHeight - pad) / size.height,
          Math.max(0, element.clientWidth - pad) / size.width,
        ),
      );
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(element);
    return () => observer.disconnect();
  }, [framed, size.height, size.width]);

  return (
    <div
      ref={box}
      className={cn(
        "relative grid min-h-0 min-w-0 flex-1 grid-cols-1 grid-rows-1 place-items-center overflow-hidden",
        framed &&
          "bg-[radial-gradient(circle_at_50%_40%,theme(colors.neutral.800),theme(colors.neutral.950))]",
      )}
    >
      <div
        className={cn(
          "min-h-0 min-w-0 overflow-hidden bg-white",
          framed
            ? "rounded-[2.6rem] shadow-2xl ring-[10px] ring-neutral-800 outline outline-1 outline-neutral-700"
            : "size-full",
        )}
        style={
          framed
            ? { width: size.width, height: size.height, transform: `scale(${String(scale)})` }
            : undefined
        }
      >
        {inline ? (
          <div className="size-full [contain:layout]">{inline}</div>
        ) : (
          <iframe
            title="Snowblocks shell prototype"
            src="/prototype?embed=1"
            className="size-full border-0"
          />
        )}
      </div>
    </div>
  );
}

function BarButton({
  children,
  active,
  label,
  onClick,
  className,
}: {
  children: ReactNode;
  active?: boolean;
  label?: string;
  onClick: () => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2 outline-none focus-visible:ring-2 focus-visible:ring-neutral-400",
        active
          ? "bg-neutral-100 font-medium text-neutral-900"
          : "text-neutral-400 hover:bg-neutral-800 hover:text-neutral-100",
        className,
      )}
    >
      {children}
    </button>
  );
}

function PrototypeBar() {
  const panel = useProto((s) => s.panel);
  const device = useTweak("device");
  const dark = useDark();
  return (
    <div className="flex h-11 shrink-0 items-center gap-1 overflow-hidden border-t border-neutral-800 bg-neutral-900 px-2 sm:gap-3">
      <p className="min-w-0 flex-1 truncate px-1 text-neutral-400">
        <span className="font-medium text-neutral-200">Snowblocks design system.</span>{" "}
        <span className="hidden lg:inline">
          Station, in light and dark. Press 0 to flip the theme.
        </span>
      </p>
      <a
        href="/design"
        target="_top"
        className="hidden h-7 shrink-0 items-center rounded-md px-2 text-neutral-400 outline-none hover:bg-neutral-800 hover:text-neutral-100 focus-visible:ring-2 focus-visible:ring-neutral-400 md:flex"
      >
        Design system
      </a>
      <div className="flex items-center gap-0.5">
        {(Object.keys(DEVICES) as (keyof typeof DEVICES)[]).map((id) => {
          const Icon = DEVICES[id].icon;
          return (
            <BarButton
              key={id}
              label={DEVICES[id].label}
              active={device === id}
              onClick={() => setTweak("device", id)}
              className="px-1.5"
            >
              <Icon className="size-4" />
            </BarButton>
          );
        })}
        <span className="mx-1 h-4 w-px bg-neutral-700" />
        <BarButton
          label={dark ? "Light theme" : "Dark theme"}
          onClick={() => setTweak("theme", dark ? "light" : "dark")}
          className="px-1.5"
        >
          {dark ? <Sun className="size-4" /> : <MoonStar className="size-4" />}
        </BarButton>
        <BarButton
          label="Icons"
          active={panel === "icons"}
          onClick={() => store.set({ panel: panel === "icons" ? null : "icons" })}
        >
          <Blocks className="size-4" />
          <span className="hidden sm:inline">Icons</span>
        </BarButton>
        <BarButton
          label="States"
          active={panel === "states"}
          onClick={() => store.set((s) => ({ panel: s.panel === "states" ? null : "states" }))}
        >
          <SlidersHorizontal className="size-4" />
          <span className="hidden sm:inline">States</span>
          <kbd className="hidden rounded border border-current/30 px-1 text-[10px] opacity-70 sm:inline">
            \
          </kbd>
        </BarButton>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- states panel

function Segmented({ tweak }: { tweak: TweakDef }) {
  const value = useTweak(tweak.id);
  const why = tweak.options.find((option) => option.value === value)?.hint;
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-baseline justify-between gap-2">
        <span className="font-medium text-neutral-200">{tweak.label}</span>
      </div>
      {tweak.hint && <p className="-mt-1 text-xs leading-snug text-neutral-500">{tweak.hint}</p>}
      <div
        className={cn(
          "gap-1 rounded-lg bg-neutral-950/70 p-1",
          tweak.id === "plate" ? "grid grid-cols-3" : "flex flex-wrap",
        )}
      >
        {tweak.options.map((option) => (
          <button
            key={option.value}
            type="button"
            aria-pressed={value === option.value}
            onClick={() =>
              tweak.id === "scenario" && option.value === "first"
                ? restartFirstRun()
                : tweak.id === "rail"
                  ? showRail(option.value)
                  : setTweak(tweak.id, option.value)
            }
            className={cn(
              "flex min-h-6 flex-1 items-center justify-center gap-1.5 rounded-md px-2 py-0.5 text-xs whitespace-nowrap outline-none focus-visible:ring-2 focus-visible:ring-neutral-400",
              value === option.value
                ? "bg-neutral-100 font-medium text-neutral-900"
                : "text-neutral-400 hover:bg-neutral-800 hover:text-neutral-100",
            )}
          >
            {option.label}
          </button>
        ))}
      </div>
      {why && <p className="text-xs leading-snug text-neutral-400">{why}</p>}
    </div>
  );
}

function Group({
  title,
  note,
  children,
}: {
  title: string;
  note?: string | undefined;
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-3 border-b border-neutral-800 px-3 py-4">
      <div className="flex flex-col gap-0.5">
        <h3 className="text-[11px] font-semibold tracking-wide text-neutral-500 uppercase">
          {title}
        </h3>
        {note && <p className="text-xs leading-snug text-neutral-400">{note}</p>}
      </div>
      {children}
    </section>
  );
}

function ActionButton({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex min-h-7 items-center gap-2 rounded-md border border-neutral-700 px-2 py-1 text-left text-xs text-neutral-200 outline-none hover:bg-neutral-800 focus-visible:ring-2 focus-visible:ring-neutral-400"
    >
      {children}
    </button>
  );
}

/** The ways in: the first screens of the app, and the page they lead to for a domain. */
const ENTRIES: { label: string; run: () => void }[] = [
  {
    label: "Open the app for the first time",
    run: () => {
      setTweak("host", "app");
      openOverlay("entry/where");
    },
  },
  { label: "Sign in", run: () => openOverlay("entry/signin") },
  { label: "Your session ended", run: () => openOverlay("entry/ended") },
  { label: "Join with an invitation", run: () => openOverlay("entry/join") },
  { label: "Use an invitation that is spent", run: () => openOverlay("entry/join-used") },
  { label: "No workspaces yet", run: () => openOverlay("entry/no-workspaces") },
  { label: "Your access ended", run: () => openOverlay("entry/access-ended") },
  {
    label: "Every Snowblocks the app knows",
    run: () => {
      setTweak("host", "app");
      openOverlay("entry/connections");
    },
  },
  {
    label: "Allow the command line",
    run: () => {
      setTweak("host", "browser");
      openOverlay("entry/command-line");
    },
  },
  {
    label: "Move from this machine to a server",
    run: () => {
      setTweak("domain", "local");
      openSettings("instance/overview");
    },
  },
  {
    label: "Add your own domain",
    run: () => {
      setTweak("domain", "ip");
      openSettings("instance/overview");
    },
  },
];

/** The windows that choose and add blocks, and what comes of it. */
const BLOCK_STATES: { label: string; run: () => void }[] = [
  { label: "Get started on the first visit", run: () => atStart(null) },
  { label: "Choose your blocks", run: () => atStart("choose-blocks") },
  { label: "Add the apps you use", run: () => atStart("choose-apps") },
  { label: "The plus as an Admin", run: () => at("admin", "off", () => openOverlay("add")) },
  { label: "Its apps", run: () => at("admin", "plain", () => openOverlay("add/external")) },
  { label: "Its custom blocks", run: () => at("admin", "plain", () => openOverlay("add/custom")) },
  { label: "The plus as an Editor", run: () => at("editor", "off", () => openOverlay("add")) },
  { label: "A block taken off the rail", run: () => at("owner", "off", () => go("home")) },
  { label: "A personal block", run: () => at("owner", "own", () => go("b/my-gmail")) },
  {
    label: "Your own Gmail beside everyone’s",
    run: () => at("owner", "twice", () => go("b/my-gmail")),
  },
  {
    label: "Another Notion",
    run: () => at("owner", "plain", () => openOverlay("add/app:notion")),
  },
  {
    label: "An address that differs per customer",
    run: () => at("owner", "plain", () => openOverlay("add/app:n8n")),
  },
  {
    label: "A search that finds nothing",
    run: () => at("owner", "plain", () => openOverlay("add:Ledgerly")),
  },
  {
    label: "Blocks in Settings",
    run: () => at("owner", "plain", () => openSettings("workspace/blocks")),
  },
  {
    label: "Settings of a block",
    run: () => at("owner", "plain", () => openSettings("blocks/crm")),
  },
  {
    label: "The same as an Editor",
    run: () => at("editor", "plain", () => openSettings("blocks/crm")),
  },
];

/** The first visit to a workspace with a name, with one of its windows open. */
function atStart(overlay: string | null) {
  restartFirstRun();
  nameWorkspace("Tidewater Labs");
  go("start");
  if (overlay) openOverlay(overlay);
}

/** Six months in at Tidewater Labs, in a role and with a rail. */
function at(role: string, rail: string, then: () => void) {
  setTweak("scenario", "mix");
  switchWorkspace("labs");
  setTweak("role", role);
  showRail(rail);
  store.set({ settings: null, overlay: null });
  then();
}

/** One-click starts for the journeys the issue asks to compare in every shell. */
const JOURNEYS: { label: string; note: string; run: () => void }[] = [
  {
    label: "Review leads",
    note: "Six months in, mid-task in Leads.",
    run: () => {
      setTweak("scenario", "mix");
      switchWorkspace("labs");
      go("b/leads/leads");
    },
  },
  {
    label: "Switch business, same-named CRM",
    note: "Tidewater Advisory also has a CRM, and a client called Halden.",
    run: () => switchWorkspace(store.get().ws === "advisory" ? "labs" : "advisory"),
  },
  {
    label: "Follow a link into another block",
    note: "From a lead to its company in CRM, then back.",
    run: () => {
      switchWorkspace("labs");
      go("b/leads/leads", { peek: "lead:ines" });
    },
  },
  {
    label: "Hand off to your agent, then return",
    note: "The agent changes the record. No notification arrives.",
    run: () => {
      switchWorkspace("labs");
      go("b/crm/companies", { peek: "company:halden" });
      window.setTimeout(() => simulateAgentEdit("company:halden"), 1200);
    },
  },
  {
    label: "An automation needs you",
    note: "A new approval arrives while you work.",
    run: () => simulateArrival(),
  },
  {
    label: "Open an external app",
    note: "Stripe is an external block.",
    run: () => {
      switchWorkspace("labs");
      store.set((s) => ({ handoff: { block: "stripe", n: (s.handoff?.n ?? 0) + 1 } }));
    },
  },
];

function StatesPanel() {
  const shell = useProto((s) => s.shell);
  const tweaks = tweaksFor(shell);
  const group = (id: TweakDef["group"]) => tweaks.filter((tweak) => tweak.group === id);
  return (
    <aside className="flex w-80 shrink-0 flex-col border-l border-neutral-800 bg-neutral-900">
      <div className="flex h-11 shrink-0 items-center gap-2 border-b border-neutral-800 px-3">
        <SlidersHorizontal className="size-4 text-neutral-400" />
        <h2 className="font-medium">States</h2>
        <button
          type="button"
          onClick={() => store.set({ tweaks: {} })}
          className="ml-auto flex h-7 items-center gap-1.5 rounded-md px-2 text-xs text-neutral-400 outline-none hover:bg-neutral-800 hover:text-neutral-100 focus-visible:ring-2 focus-visible:ring-neutral-400"
        >
          <RotateCcw className="size-3.5" />
          Reset
        </button>
        <button
          type="button"
          aria-label="Close the panel"
          onClick={() => store.set({ panel: null })}
          className="grid size-7 place-items-center rounded-md text-neutral-400 outline-none hover:bg-neutral-800 hover:text-neutral-100 focus-visible:ring-2 focus-visible:ring-neutral-400"
        >
          <X className="size-4" />
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <Group title="Choosing and adding blocks">
          {BLOCK_STATES.map(({ label, run }) => (
            <ActionButton key={label} onClick={run}>
              <Play className="size-3.5 shrink-0 text-neutral-500" />
              {label}
            </ActionButton>
          ))}
        </Group>
        <Group title="Ways in">
          {ENTRIES.map(({ label, run }) => (
            <ActionButton key={label} onClick={run}>
              <Play className="size-3.5 shrink-0 text-neutral-500" />
              {label}
            </ActionButton>
          ))}
        </Group>
        <Group title="What to look at" note="The same design in other situations.">
          {group("scenario").map((tweak) => (
            <Segmented key={tweak.id} tweak={tweak} />
          ))}
          <ActionButton
            onClick={() => {
              setTweak("device", "phone");
              go("home");
            }}
          >
            <Play className="size-3.5" />
            Show Home on a phone
          </ActionButton>
          <ActionButton onClick={restartFirstRun}>
            <Play className="size-3.5" />
            Start first-run setup
          </ActionButton>
        </Group>
        <Group title="Try a journey" note="Each one puts you at the start of a moment to replay.">
          {JOURNEYS.map((journey) => (
            <ActionButton key={journey.label} onClick={journey.run}>
              <Play className="size-3.5 shrink-0 text-neutral-500" />
              <span className="flex flex-col">
                <span>{journey.label}</span>
                <span className="text-neutral-500">{journey.note}</span>
              </span>
            </ActionButton>
          ))}
        </Group>
      </div>
    </aside>
  );
}

function IconsPanel() {
  const settings = useProto((s) => s.tweaks);
  const dark = useDark();
  const selected = useTweak("icons");
  const saved = useProto((s) => s.pinnedIcons);
  const [browse, setBrowse] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const notice = noticeFor(selected);
  const changeColour = (colour: string) => {
    const sequence = iconSuite
      .map(({ id }) => paints.indexOf((editing === id ? colour : paintOf(id, settings)) ?? ""))
      .join("");
    setTweak("colours", sequence);
    if (
      settings.paint === "mono" ||
      ((settings.paint ?? "auto") === "auto" && settings.direction === "g")
    )
      setTweak("paint", "vivid");
  };
  const index = sources.findIndex((s) => s.id === selected);
  const current = sources[index];
  const step = (by: number) => {
    const next = sources[index < 0 ? 0 : (index + by + sources.length) % sources.length];
    if (next) setTweak("icons", next.id);
  };
  const capture = () =>
    Object.fromEntries(iconTweaks.flatMap(({ id }) => (settings[id] ? [[id, settings[id]]] : [])));
  const apply = (values: Record<string, string>) => {
    const tweaks = { ...settings };
    for (const { id } of iconTweaks) delete tweaks[id];
    store.set({ tweaks: { ...tweaks, ...values } });
  };
  const preview = (source: string, night: boolean, editable = false) => (
    <div
      className={cn(
        "art-preview flex w-full items-center justify-between rounded-md p-2",
        night ? "art-dark bg-[#141517]" : "bg-[#e7e8ea]",
      )}
    >
      {iconSuite.map((block) => {
        const art = <Artwork block={block} settings={{ ...settings, icons: source }} />;
        return editable ? (
          <button
            key={block.id}
            className="size-[25px] rounded-[4px] hover:ring-2 hover:ring-blue-400 aria-pressed:ring-2 aria-pressed:ring-blue-400"
            type="button"
            aria-label={"Colour for " + block.name + " in " + (night ? "dark" : "light")}
            aria-pressed={editing === block.id}
            title={"Change " + block.name + " colour"}
            onClick={() => setEditing(editing === block.id ? null : block.id)}
          >
            {art}
          </button>
        ) : (
          <span className="size-[25px] rounded-[4px]" key={block.id} title={block.name}>
            {art}
          </span>
        );
      })}
    </div>
  );
  return (
    <aside
      aria-label="Block icons"
      onKeyDown={(event) => {
        if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
        if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
          event.preventDefault();
          step(event.key === "ArrowLeft" ? -1 : 1);
        }
      }}
      className="flex w-80 max-w-[100vw] max-h-full overflow-y-auto shrink-0 flex-col border-l border-neutral-800 bg-neutral-900"
    >
      <div className="flex h-11 shrink-0 items-center gap-1 border-b border-neutral-800 px-3">
        <Blocks className="mr-1 size-4 text-neutral-400" />
        <h2 className="mr-auto font-medium">Block icons</h2>
        <BarButton
          label="Reset icons"
          onClick={() => {
            apply({});
            setEditing(null);
          }}
        >
          <RotateCcw className="size-3.5" />
          Reset
        </BarButton>
        <BarButton label="Close icons" onClick={() => store.set({ panel: null })}>
          <X className="size-4" />
        </BarButton>
      </div>
      <div className="flex shrink-0 flex-col gap-2 border-b border-neutral-800 p-3">
        <Segmented tweak={direction} />
        <div className="flex items-center justify-between gap-1">
          <BarButton label="Previous set" onClick={() => step(-1)}>
            <ChevronLeft className="size-4" />
          </BarButton>
          <button
            type="button"
            className="min-w-0 flex-1 rounded-md bg-neutral-800 py-1.5 font-medium hover:bg-neutral-700"
            aria-expanded={browse}
            onClick={() => setBrowse(!browse)}
          >
            {current?.label ?? "Original"}{" "}
            <span className="ml-1 text-xs text-neutral-400">
              {current && String(index + 1) + "/" + String(sources.length)}
            </span>
          </button>
          <BarButton label="Next set" onClick={() => step(1)}>
            <ChevronRight className="size-4" />
          </BarButton>
        </div>
        {current && (
          <div className="flex flex-col gap-1">
            {preview(current.id, false, true)}
            {preview(current.id, true, true)}
            {editing ? (
              <div className="flex items-center justify-between py-1">
                {paints.map((colour) => (
                  <button
                    type="button"
                    key={colour}
                    aria-label={"Set " + editing + " to " + colour}
                    title={colour}
                    aria-pressed={paintOf(editing, settings) === colour}
                    className="size-5 rounded-full ring-offset-2 ring-offset-neutral-900 hover:ring-2 aria-pressed:ring-2"
                    onClick={() => changeColour(colour)}
                    style={{ background: "var(--p-" + colour + ")" }}
                  />
                ))}
                <BarButton label="Done with colour" onClick={() => setEditing(null)}>
                  <X className="size-3.5" />
                </BarButton>
              </div>
            ) : (
              <div className="flex justify-between px-1 text-[11px] text-neutral-400">
                <span>Pick a block to change its colour.</span>
                {notice && (
                  <a href={notice} target="_blank" rel="noreferrer" className="underline">
                    Credits
                  </a>
                )}
              </div>
            )}
          </div>
        )}
        <div className="flex items-center justify-between text-xs [&>button]:px-1.5">
          <BarButton
            label={browse ? "Appearance" : "All sets"}
            active={browse}
            onClick={() => setBrowse(!browse)}
          >
            {browse ? "Appearance" : "All sets"}
          </BarButton>
          <BarButton label="Pin current look" onClick={() => store.set({ pinnedIcons: capture() })}>
            {saved ? "Replace pin" : "Pin look"}
          </BarButton>
          {saved && (
            <BarButton
              label="Swap with pin"
              onClick={() => {
                store.set({ pinnedIcons: capture() });
                apply(saved);
              }}
            >
              Swap
            </BarButton>
          )}
          <BarButton
            label="Original icons"
            active={selected === "original"}
            onClick={() =>
              setTweak(
                "icons",
                selected === "original" ? (sources[0]?.id ?? "original") : "original",
              )
            }
          >
            Original
          </BarButton>
        </div>
      </div>
      {browse ? (
        <div className="flex min-h-0 flex-col gap-2 overflow-auto p-3">
          {sources.map((source) => (
            <button
              type="button"
              aria-pressed={selected === source.id}
              key={source.id}
              onClick={() => setTweak("icons", source.id)}
              className="shrink-0 rounded-lg p-1 text-left text-xs text-neutral-300 hover:bg-neutral-800 aria-pressed:bg-neutral-700 aria-pressed:ring-1 aria-pressed:ring-neutral-300"
            >
              <span className="mb-1 block pl-1">{source.label}</span>
              {preview(source.id, dark)}
            </button>
          ))}
        </div>
      ) : (
        <div className="flex min-h-0 flex-col gap-3 overflow-y-auto p-3">
          {current ? (
            treatments.map((tweak) => <Segmented key={tweak.id} tweak={tweak} />)
          ) : (
            <p className="text-xs text-neutral-300">
              The original tiles use the workspace palette. Choose a set to adjust its appearance.
            </p>
          )}
          <div className="flex items-center gap-2">
            <BarButton
              label="Show all nine and external apps"
              active={settings.scenario === "suite"}
              onClick={() => {
                switchWorkspace("labs");
                setTweak("scenario", "suite");
                go("home");
              }}
            >
              All nine + apps
            </BarButton>
            <BarButton
              label="Compact rail"
              active={settings.look === "compact"}
              onClick={() => setTweak("look", settings.look === "compact" ? "default" : "compact")}
            >
              Compact
            </BarButton>
          </div>
        </div>
      )}
    </aside>
  );
}
