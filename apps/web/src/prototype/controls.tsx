// PROTOTYPE ONLY. The chrome around the prototype: the device stage, the bar at the bottom
// and the tweaks panel. It is dark on purpose so nobody mistakes it for the design.
import {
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

import { go, simulateAgentEdit, simulateArrival, switchWorkspace } from "./nav";
import { restartFirstRun } from "./pages/start-model";
import { store, useProto } from "./state";
import { setTweak, SHELLS, tweaksFor, useTweak, type TweakDef } from "./tweaks";

const DEVICES = {
  desktop: { width: 0, height: 0, label: "Desktop", icon: Monitor },
  tablet: { width: 820, height: 1180, label: "Tablet", icon: Tablet },
  phone: { width: 390, height: 844, label: "Phone", icon: Smartphone },
} as const;

export function Stage({ inline }: { inline?: ReactNode }) {
  const panel = useProto((s) => s.panel);
  return (
    <div className="flex h-dvh flex-col bg-neutral-950 text-[13px] text-neutral-200">
      <div className="flex min-h-0 flex-1">
        <DeviceStage inline={inline} />
        {panel && (
          <div className="dark flex max-sm:absolute max-sm:inset-y-0 max-sm:right-0 max-sm:bottom-11 max-sm:z-50">
            <TweaksPanel />
          </div>
        )}
      </div>
      <div className="dark">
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
  const shell = useProto((s) => s.shell);
  const panel = useProto((s) => s.panel);
  const device = useTweak("device");
  const theme = useTweak("theme");
  const meta = SHELLS.find((entry) => entry.id === shell);
  return (
    <div className="flex h-11 shrink-0 items-center gap-1 overflow-hidden border-t border-neutral-800 bg-neutral-900 px-2 sm:gap-3">
      <p className="min-w-0 flex-1 truncate px-1 text-neutral-400">
        <span className="font-medium text-neutral-200">Snowblocks shell prototype.</span>{" "}
        <span className="hidden md:inline">{meta?.idea}</span>
      </p>
      <div className="ml-auto flex items-center gap-0.5">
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
          label={theme === "dark" ? "Light theme" : "Dark theme"}
          onClick={() => setTweak("theme", theme === "dark" ? "light" : "dark")}
          className="px-1.5"
        >
          {theme === "dark" ? <Sun className="size-4" /> : <MoonStar className="size-4" />}
        </BarButton>
        <BarButton
          label="Tweaks"
          active={panel}
          onClick={() => store.set((s) => ({ panel: !s.panel }))}
        >
          <SlidersHorizontal className="size-4" />
          <span className="hidden sm:inline">Tweaks</span>
          <kbd className="hidden rounded border border-current/30 px-1 text-[10px] opacity-70 sm:inline">
            \
          </kbd>
        </BarButton>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- tweaks panel

function Segmented({ tweak }: { tweak: TweakDef }) {
  const value = useTweak(tweak.id);
  const why = tweak.options.find((option) => option.value === value)?.hint;
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-baseline justify-between gap-2">
        <span className="font-medium text-neutral-200">{tweak.label}</span>
      </div>
      {tweak.hint && <p className="-mt-1 text-xs leading-snug text-neutral-500">{tweak.hint}</p>}
      <div className="flex flex-wrap gap-1 rounded-lg bg-neutral-950/70 p-1">
        {tweak.options.map((option) => (
          <button
            key={option.value}
            type="button"
            aria-pressed={value === option.value}
            onClick={() =>
              tweak.id === "scenario" && option.value === "first"
                ? restartFirstRun()
                : setTweak(tweak.id, option.value)
            }
            className={cn(
              "min-h-6 flex-1 rounded-md px-2 py-0.5 text-xs whitespace-nowrap outline-none focus-visible:ring-2 focus-visible:ring-neutral-400",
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

/** Whole Home pages to start from. Each sets the tweaks that shape Home and leaves the rest. */
const HOME_STARTS: { label: string; set: Record<string, string> }[] = [
  { label: "Centred and calm", set: {} },
  {
    label: "Last round, for comparison",
    set: {
      "home-greeting": "time",
      "home-type": "plain",
      "home-recents": "grid",
      "home-blocks-place": "under",
      "home-place": "top",
      "search-from-home": "window",
    },
  },
  {
    label: "Rows and a dock",
    set: { "home-recents": "rows", "home-blocks": "icons", "home-blocks-place": "foot" },
  },
  {
    label: "Serif and a box",
    set: { "home-type": "serif", "home-field": "box", "home-blocks-place": "foot" },
  },
  {
    label: "Centred, six cards",
    set: { "home-recents": "grid", "home-type": "plain", "home-greeting": "time" },
  },
];
const HOME_PARTS = [
  "home-greeting",
  "home-type",
  "home-field",
  "search-from-home",
  "home-recents",
  "home-blocks",
  "home-blocks-place",
  "home-place",
];

function startHomeFrom(set: Record<string, string>): void {
  store.set((s) => {
    const tweaks = { ...s.tweaks };
    for (const id of HOME_PARTS) delete tweaks[id];
    return { tweaks: { ...tweaks, ...set } };
  });
  go("home");
}

/** One-click starts for the journeys the issue asks to compare in every shell. */
const JOURNEYS: { label: string; note: string; run: () => void }[] = [
  {
    label: "Review prospects",
    note: "Six months in, mid-task in Leads.",
    run: () => {
      setTweak("scenario", "mix");
      switchWorkspace("labs");
      go("b/leads/prospects");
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
      go("b/leads/prospects", { peek: "lead:ines" });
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

function TweaksPanel() {
  const shell = useProto((s) => s.shell);
  const tweaks = tweaksFor(shell);
  const group = (id: TweakDef["group"]) => tweaks.filter((tweak) => tweak.group === id);
  return (
    <aside className="flex w-80 shrink-0 flex-col border-l border-neutral-800 bg-neutral-900">
      <div className="flex h-11 shrink-0 items-center gap-2 border-b border-neutral-800 px-3">
        <SlidersHorizontal className="size-4 text-neutral-400" />
        <h2 className="font-medium">Tweaks</h2>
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
          aria-label="Close tweaks"
          onClick={() => store.set({ panel: false })}
          className="grid size-7 place-items-center rounded-md text-neutral-400 outline-none hover:bg-neutral-800 hover:text-neutral-100 focus-visible:ring-2 focus-visible:ring-neutral-400"
        >
          <X className="size-4" />
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <Group
          title="Home"
          note="One view: a greeting, search, what you opened last and your blocks. Start from a whole page and change one thing."
        >
          <div className="flex flex-wrap gap-1">
            {HOME_STARTS.map((start) => (
              <ActionButton key={start.label} onClick={() => startHomeFrom(start.set)}>
                {start.label}
              </ActionButton>
            ))}
          </div>
          {group("home").map((tweak) => (
            <Segmented key={tweak.id} tweak={tweak} />
          ))}
        </Group>
        <Group title="Phone" note="Switch the device to Phone in the bar below to see these.">
          {group("phone").map((tweak) => (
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
        </Group>
        <Group title="Scenario">
          {group("scenario").map((tweak) => (
            <Segmented key={tweak.id} tweak={tweak} />
          ))}
          <ActionButton onClick={restartFirstRun}>
            <Play className="size-3.5" />
            Start first-run setup
          </ActionButton>
        </Group>
        <Group title="Try a journey" note="Each one puts you at the start of a moment to compare.">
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
        <Group title="Frame">
          {group("frame").map((tweak) => (
            <Segmented key={tweak.id} tweak={tweak} />
          ))}
        </Group>
      </div>
    </aside>
  );
}
