// PROTOTYPE ONLY. The design system's reference page, at /design. It draws every token and part
// with the same theme.css and components as the prototype, so it cannot drift from them. The
// rules it shows are written down in DESIGN.md at the repository root.
import {
  BookOpen,
  CalendarClock,
  Contact,
  FolderKanban,
  MoonStar,
  PenLine,
  Send,
  Sun,
  Telescope,
  Workflow,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { cn } from "@/lib/utils";

import "../fonts";
import { Button, buttonVariants } from "../ui/button";
import { ToggleGroup, ToggleGroupItem } from "../ui/toggle-group";
import { TooltipProvider } from "../ui/tooltip";
import { Components, States } from "./components";
import {
  Chip,
  Figure,
  Group,
  Section,
  Stage,
  ThemeContext,
  Token,
  TokenRow,
  TokenTable,
} from "./parts";

type Theme = "light" | "dark";
type Look = "default" | "compact";

function applyTheme(theme: Theme) {
  const root = document.documentElement;
  root.classList.add("proto-doc");
  root.classList.toggle("dark", theme === "dark");
}

function applyLook(look: Look) {
  document.documentElement.dataset.look = look;
}

/** The two choices as the prototype and this page read them. A default is left out. */
function asQuery(theme: Theme, look: Look) {
  return `${look === "compact" ? "&look=compact" : ""}${theme === "dark" ? "&theme=dark" : ""}`;
}

/** One choice of two, drawn as a pair of buttons. */
function Switcher<T extends string>({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: T;
  onChange: (value: T) => void;
  options: { value: T; label: string; icon?: LucideIcon }[];
}) {
  return (
    <ToggleGroup
      aria-label={label}
      variant="outline"
      size="sm"
      spacing={0}
      value={[value]}
      onValueChange={(next) => {
        const picked = options.find((option) => option.value === next[0]);
        if (picked) onChange(picked.value);
      }}
    >
      {options.map(({ value: option, label: name, icon: Icon }) => (
        <ToggleGroupItem key={option} value={option}>
          {Icon && <Icon aria-hidden />}
          {name}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}

const SECTIONS = [
  { id: "overview", label: "Overview" },
  { id: "surfaces", label: "Surfaces" },
  { id: "colour", label: "Colour" },
  { id: "type", label: "Type" },
  { id: "shape", label: "Shape and density" },
  { id: "depth", label: "Depth" },
  { id: "motion", label: "Motion" },
  { id: "parts", label: "Parts" },
  { id: "states", label: "States" },
  { id: "rules", label: "Rules" },
] as const;

export default function DesignPage() {
  const [theme, setTheme] = useState<Theme>(() => {
    const asked = new URLSearchParams(window.location.search).get("theme");
    const first: Theme = asked === "dark" ? "dark" : "light";
    applyTheme(first);
    return first;
  });
  const flip = (next: Theme) => {
    applyTheme(next);
    setTheme(next);
  };
  const [look, setLook] = useState<Look>(() => {
    const asked = new URLSearchParams(window.location.search).get("look");
    const first: Look = asked === "compact" ? "compact" : "default";
    applyLook(first);
    return first;
  });
  useEffect(() => {
    applyLook(look);
    return () => {
      delete document.documentElement.dataset.look;
    };
  }, [look]);
  // The address says what is on screen, so a link opens the same page.
  useEffect(() => {
    const query = asQuery(theme, look).slice(1);
    const { pathname, hash } = window.location;
    window.history.replaceState(null, "", `${pathname}${query && `?${query}`}${hash}`);
  }, [theme, look]);
  // The class is put back on every mount, because the cleanup below takes it away.
  useEffect(() => {
    applyTheme(theme);
  }, [theme]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.target instanceof HTMLInputElement) return;
      if (event.key === "0")
        flip(document.documentElement.classList.contains("dark") ? "light" : "dark");
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.documentElement.classList.remove("proto-doc", "dark");
    };
  }, []);

  const sheet = useRef<HTMLDivElement>(null);
  const [current, setCurrent] = useState<string>("overview");
  useEffect(() => {
    const root = sheet.current;
    if (!root) return undefined;
    const observer = new IntersectionObserver(
      (entries) => {
        const top = entries.find((entry) => entry.isIntersecting);
        if (top) setCurrent(top.target.id);
      },
      { root, rootMargin: "-10% 0px -80% 0px" },
    );
    for (const section of root.querySelectorAll("section[id]")) observer.observe(section);
    return () => observer.disconnect();
  }, []);

  return (
    <ThemeContext value={theme}>
      <TooltipProvider delay={350}>
        <div className="flex h-dvh flex-col bg-frame text-sm text-foreground">
          <header className="flex h-(--bar-h) shrink-0 items-center gap-3 pr-(--inset) pl-4">
            <p className="font-semibold">Snowblocks design system</p>
            <p className="text-text-2">Station</p>
            <div className="ml-auto flex items-center gap-2">
              <Switcher
                label="Look"
                value={look}
                onChange={setLook}
                options={[
                  { value: "default", label: "Default" },
                  { value: "compact", label: "Compact" },
                ]}
              />
              <Switcher
                label="Theme"
                value={theme}
                onChange={flip}
                options={[
                  { value: "light", label: "Light", icon: Sun },
                  { value: "dark", label: "Dark", icon: MoonStar },
                ]}
              />
              <a
                href={`/prototype?at=home${asQuery(theme, look)}`}
                className={buttonVariants({ variant: "outline", size: "sm" })}
              >
                Open the prototype
              </a>
            </div>
          </header>
          <div className="flex min-h-0 flex-1">
            <nav aria-label="Sections" className="flex w-52 shrink-0 flex-col gap-px px-2 pt-2">
              {SECTIONS.map((section) => (
                <a
                  key={section.id}
                  href={`#${section.id}`}
                  aria-current={current === section.id ? "true" : undefined}
                  className={cn(
                    "flex h-(--row-h) items-center rounded-lg px-2 text-text-2 hover:bg-(--wash-hover) hover:text-foreground",
                    current === section.id &&
                      "bg-(--wash-on) font-medium text-foreground hover:bg-(--wash-on)",
                  )}
                >
                  {section.label}
                </a>
              ))}
            </nav>
            <main
              ref={sheet}
              className="sheet mr-(--inset) mb-(--inset) min-w-0 flex-1 overflow-y-auto scroll-smooth rounded-(--r-panel) surface-panel motion-reduce:scroll-auto"
            >
              <div className="mx-auto flex max-w-[60rem] flex-col gap-[calc(var(--space-8)*2)] px-(--space-10) pt-[calc(var(--space-6)*2)] pb-24">
                <Overview />
                <Surfaces />
                <Colour />
                <Type />
                <Shape />
                <Depth />
                <Motion />
                <Components />
                <States />
                <Rules />
              </div>
            </main>
          </div>
        </div>
      </TooltipProvider>
    </ThemeContext>
  );
}

// ---------------------------------------------------------------- overview

const PRINCIPLES = [
  {
    title: "One sheet on the window",
    body: "The rail and the title bar sit on the window. Everything a tab holds sits on one sheet set into it. Depth comes from that step, not from shadows.",
  },
  {
    title: "States are one ink",
    body: "Hover, selected and pressed are the same ink at three strengths, laid over whatever is underneath. They hold on every surface in both themes.",
  },
  {
    title: "Colour means something",
    body: "Neutral steel does the work. A palette colour names a block or a status, and orange marks what needs you. The main button is ink.",
  },
  {
    title: "Fast and still",
    body: "Hover changes at once. Things arrive in 150 to 200 milliseconds and leave faster. Nothing moves unless you moved it.",
  },
];

function Overview() {
  return (
    <section id="overview" aria-labelledby="overview-title" className="scroll-mt-8">
      <h1
        id="overview-title"
        className="type-display text-[length:var(--fs-display)] leading-[1.1]"
      >
        Station
      </h1>
      <p className="mt-4 max-w-[62ch] text-lg text-text-2">
        Snowblocks looks like the inside of a polar research station: matte steel walls, painted
        equipment and one signal colour. It is plain, compact and quick, in light and in dark.
      </p>
      <ul className="mt-10 grid grid-cols-2 gap-x-10 gap-y-7 @container">
        {PRINCIPLES.map((principle) => (
          <li key={principle.title}>
            <h2 className="font-semibold">{principle.title}</h2>
            <p className="mt-1 max-w-[46ch] text-text-2">{principle.body}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}

// ---------------------------------------------------------------- surfaces

function Surfaces() {
  return (
    <Section
      id="surfaces"
      title="Surfaces"
      lead="Six solid surfaces, from the window up to what floats. The window is the darkest in both themes, and each step up is a little lighter."
    >
      <Group title="How they stack">
        <Stage>
          <p className="mb-3 text-text-2">
            Window <Token>--frame</Token>
          </p>
          <div className="rounded-(--r-panel) surface-panel p-4">
            <p className="mb-3 text-text-2">
              Sheet <Token>--panel</Token>
            </p>
            <div className="flex flex-wrap items-start gap-4">
              <div className="w-56 rounded-lg surface-card p-3">
                <p className="font-medium">Card</p>
                <p className="text-text-2">A recent item, a settings group.</p>
                <Token>--card</Token>
              </div>
              <div className="w-56 rounded-xl surface-pop p-3">
                <p className="font-medium">Popover</p>
                <p className="text-text-2">Menus, search, dialogs.</p>
                <Token>--popover</Token>
              </div>
              <div className="w-56 rounded-lg bg-well p-3">
                <p className="font-medium">Well</p>
                <p className="text-text-2">Behind a phone drawer.</p>
                <Token>--well</Token>
              </div>
            </div>
          </div>
        </Stage>
      </Group>
      <Group title="Surface and text tokens">
        <TokenTable>
          <TokenRow swatch={<Chip className="bg-frame" />} name="Window" token="--frame">
            Behind the rail, the title bar and the sheet.
          </TokenRow>
          <TokenRow swatch={<Chip className="bg-panel" />} name="Sheet" token="--panel">
            The page list and the page.
          </TokenRow>
          <TokenRow swatch={<Chip className="bg-card" />} name="Card" token="--card">
            Raised on the sheet.
          </TokenRow>
          <TokenRow swatch={<Chip className="bg-popover" />} name="Popover" token="--popover">
            Anything that floats.
          </TokenRow>
          <TokenRow swatch={<Chip className="bg-foreground" />} name="Text" token="--foreground">
            Names, values and the main button.
          </TokenRow>
          <TokenRow swatch={<Chip className="bg-text-2" />} name="Second text" token="--text-2">
            Descriptions and labels at rest.
          </TokenRow>
          <TokenRow swatch={<Chip className="bg-text-3" />} name="Faint text" token="--text-3">
            Counts, times and placeholders.
          </TokenRow>
          <TokenRow swatch={<Chip className="bg-icon" />} name="Icon" token="--icon">
            Icons at rest. They take the text colour when their row is on.
          </TokenRow>
          <TokenRow swatch={<Chip className="bg-(--ov)" />} name="Ink" token="--ov">
            Mixed into every wash and hairline below.
          </TokenRow>
        </TokenTable>
      </Group>
      <Group
        title="Washes and hairlines"
        note="A state is the ink at a low strength over the surface it is on. Never pick a grey by hand."
      >
        <div className="grid grid-cols-2 gap-8">
          <div className="flex flex-col gap-1">
            {(
              [
                ["Field at rest", "--wash", "bg-(--wash)"],
                ["Hover", "--wash-hover", "bg-(--wash-hover)"],
                ["Selected", "--wash-on", "bg-(--wash-on)"],
                ["Pressed", "--wash-press", "bg-(--wash-press)"],
              ] as const
            ).map(([label, token, fill]) => (
              <div
                key={token}
                className={cn(
                  "flex h-(--row-h) items-center justify-between rounded-lg px-2",
                  fill,
                )}
              >
                <span>{label}</span>
                <Token>{token}</Token>
              </div>
            ))}
          </div>
          <div className="flex flex-col gap-3 pt-1">
            {(
              [
                ["Hairline", "--line", "border-hair"],
                ["Control edge", "--line-2", "border-hair-2"],
                ["Focused field, checkbox", "--line-3", "border-hair-3"],
              ] as const
            ).map(([label, token, edge]) => (
              <div key={token} className={cn("flex justify-between border-b pb-2", edge)}>
                <span>{label}</span>
                <Token>{token}</Token>
              </div>
            ))}
          </div>
        </div>
      </Group>
    </Section>
  );
}

// ---------------------------------------------------------------- colour

const PALETTE = [
  { name: "Red", c: "red", icon: PenLine },
  { name: "Orange", c: "orange", icon: Workflow },
  { name: "Amber", c: "amber", icon: BookOpen },
  { name: "Green", c: "green", icon: CalendarClock },
  { name: "Teal", c: "teal", icon: Telescope },
  { name: "Blue", c: "blue", icon: Contact },
  { name: "Violet", c: "violet", icon: Send },
  { name: "Pink", c: "pink", icon: FolderKanban },
  { name: "Slate", c: "slate", icon: undefined },
] as const;

const STRENGTHS = [
  {
    name: "Green",
    use: "Done, healthy",
    mark: "bg-mark-green",
    ink: "text-success",
    mk: "--mk-green",
    inkToken: "--green",
    c: "green",
  },
  {
    name: "Amber",
    use: "Waiting, check this",
    mark: "bg-mark-amber",
    ink: "text-warning",
    mk: "--mk-amber",
    inkToken: "--yellow",
    c: "amber",
  },
  {
    name: "Red",
    use: "Failed, destructive",
    mark: "bg-mark-red",
    ink: "text-destructive",
    mk: "--mk-red",
    inkToken: "--red",
    c: "red",
  },
  {
    name: "Blue",
    use: "New, for information",
    mark: "bg-mark-blue",
    ink: "text-info",
    mk: "--mk-blue",
    inkToken: "--blue",
    c: "blue",
  },
] as const;

function Colour() {
  return (
    <Section
      id="colour"
      title="Colour"
      lead="One palette of nine, the paint on a station's equipment: matte, a little greyed and even in weight, so any of them can sit beside any other. Everything coloured draws from it."
    >
      <Group title="Palette">
        <div className="grid grid-cols-9 gap-3">
          {PALETTE.map(({ name, c, icon: Icon }) => (
            <Figure key={c} label={name} token={`--p-${c}`}>
              <span
                data-c={c === "slate" ? undefined : c}
                className="tile grid aspect-square w-full place-items-center rounded-(--r-tile) text-lg font-semibold [&_svg]:size-6"
              >
                {Icon ? <Icon aria-hidden /> : "N"}
              </span>
            </Figure>
          ))}
        </div>
      </Group>
      <Group
        title="Three strengths of one hue"
        note="Paint fills a tile under a white glyph. A mark is a dot, a meter or a line. Ink is small text. Marks and ink keep the paint's hue and are held to a lightness that reads on every surface."
      >
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-hair text-left text-xs text-faint">
              <th className="py-(--space-2) pr-4 font-medium">Colour</th>
              <th className="py-(--space-2) pr-4 font-medium">Says</th>
              <th className="py-(--space-2) pr-4 font-medium">Paint</th>
              <th className="py-(--space-2) pr-4 font-medium">Mark</th>
              <th className="py-2 font-medium">Ink</th>
            </tr>
          </thead>
          <tbody>
            {STRENGTHS.map((row) => (
              <tr key={row.name} className="border-b border-hair last:border-0">
                <td className="py-2.5 pr-4 font-medium">{row.name}</td>
                <td className="py-2.5 pr-4 text-text-2">{row.use}</td>
                <td className="py-2.5 pr-4">
                  <span className="flex items-center gap-2">
                    <span data-c={row.c} className="tile size-5 rounded-(--r-sm)" />
                    <Token>--p-{row.c}</Token>
                  </span>
                </td>
                <td className="py-2.5 pr-4">
                  <span className="flex items-center gap-2">
                    <span className={cn("size-1.5 rounded-full", row.mark)} />
                    <span className="relative h-1 w-12 overflow-hidden rounded-full bg-(--wash-press)">
                      <span
                        className={cn("absolute inset-y-0 left-0 w-2/3 rounded-full", row.mark)}
                      />
                    </span>
                    <Token>{row.mk}</Token>
                  </span>
                </td>
                <td className="py-2.5">
                  <span className="flex items-center gap-2">
                    <span className={cn("font-medium", row.ink)}>{row.use.split(",")[0]}</span>
                    <Token>{row.inkToken}</Token>
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Group>
      <Group
        title="Attention"
        note="Orange marks what needs you: an unread item, a count, something waiting. It is never decoration and never the main button."
      >
        <div className="grid grid-cols-4 gap-6">
          <Figure label="Mark" token="--acc">
            <span className="flex h-8 items-center gap-2">
              <span className="size-1.5 rounded-full bg-acc" />
              Tomás replied
            </span>
          </Figure>
          <Figure label="Count" token="--acc-fill, --on-acc">
            <span className="flex h-8 items-center">
              <span className="grid h-4 min-w-4 place-items-center rounded-full bg-acc-fill px-1 text-[10px] leading-none font-semibold text-on-acc tabular-nums">
                4
              </span>
            </span>
          </Figure>
          <Figure label="Ink" token="--acc-ink">
            <span className="flex h-8 items-center font-medium text-acc-ink">
              2 waiting for you
            </span>
          </Figure>
          <Figure label="Soft fill" token="--acc-soft">
            <span className="flex h-8 items-center">
              <span className="rounded-(--r-sm) bg-(--acc-soft) px-1.5 py-0.5 text-xs font-medium text-acc-ink">
                Needs you
              </span>
            </span>
          </Figure>
        </div>
      </Group>
    </Section>
  );
}

// ---------------------------------------------------------------- type

const TYPE = [
  {
    role: "Display",
    spec: "38px, weight 450, tracking -0.03em",
    use: "The greeting on Home. One per screen at most.",
    className: "type-display text-[length:var(--fs-display)] leading-[1.1]",
    sample: "Welcome back, mara",
  },
  {
    role: "Record title",
    spec: "26px, weight 600",
    use: "A record opened as a full page.",
    className: "type-title text-[length:var(--fs-title)] leading-tight",
    sample: "Halden Robotics",
  },
  {
    role: "Title",
    spec: "20px, weight 600, or 18px in a side sheet",
    use: "A page's own name: a settings page, an Inbox item.",
    className: "type-title text-xl",
    sample: "Preferences",
  },
  {
    role: "Subhead",
    spec: "15px, weight 600",
    use: "A dialog's title, a block's name over its pages.",
    className: "text-base font-semibold tracking-tight",
    sample: "Invite a teammate",
  },
  {
    role: "Heading",
    spec: "13px, weight 600",
    use: "A page header, a card's heading.",
    className: "font-semibold",
    sample: "Starting and opening",
  },
  {
    role: "Body",
    spec: "13px, weight 400, line height 1.42",
    use: "Nearly everything.",
    className: "",
    sample: "Weekly follow-up prepared step 2 for 42 people who have not replied.",
  },
  {
    role: "Label",
    spec: "13px, weight 500",
    use: "Names in rows, buttons, the selected item.",
    className: "font-medium",
    sample: "Northgate Freight",
  },
  {
    role: "Small",
    spec: "12px, line height 1.4",
    use: "Counts, times, table headers, hints.",
    className: "text-xs text-text-2",
    sample: "148 leads, 31 to review",
  },
  {
    role: "Micro",
    spec: "10 to 11px, weight 600",
    use: "A count, a key cap, the letter inside a mark.",
    className: "text-[11px] font-semibold",
    sample: "M   12   ⌘K",
  },
  {
    role: "Mono",
    spec: "IBM Plex Mono, 12px",
    use: "Keys, code and identifiers.",
    className: "font-mono text-xs",
    sample: "⌘K   blocks.tidewater.example   ART-230",
  },
] as const;

function Type() {
  return (
    <Section
      id="type"
      title="Type"
      lead="IBM Plex Sans does the work at 13 pixels, with IBM Plex Mono for keys and code. Size steps are few and weight carries most of the hierarchy."
    >
      <div className="flex flex-col">
        {TYPE.map((row) => (
          <div
            key={row.role}
            className="grid grid-cols-[11rem_1fr] items-baseline gap-6 border-b border-hair py-4 last:border-0"
          >
            <div>
              <p className="font-medium">{row.role}</p>
              <p className="text-xs text-text-2">{row.spec}</p>
              <p className="mt-1 text-xs text-faint">{row.use}</p>
            </div>
            <p className={cn("min-w-0 truncate", row.className)}>{row.sample}</p>
          </div>
        ))}
      </div>
      <Group
        title="Numbers"
        note="Figures are tabular wherever they are compared: tables, times and counts."
      >
        <div className="flex gap-10 tabular-nums">
          <div className="flex flex-col text-right">
            <span>€24,000</span>
            <span>€9,600</span>
            <span>€118,150</span>
          </div>
          <div className="flex flex-col text-right text-text-2">
            <span>09:02</span>
            <span>10:14</span>
            <span>17:22</span>
          </div>
        </div>
      </Group>
    </Section>
  );
}

// ---------------------------------------------------------------- shape

const RADII = [
  { token: "--r-sm", px: 3, use: "Badges, checkboxes" },
  { token: "--r-md", px: 4, use: "Small buttons" },
  { token: "--r-lg", px: 5, use: "Rows, buttons, fields, tabs" },
  { token: "--r-panel", px: 6, use: "The sheet, block tiles" },
  { token: "--r-xl", px: 7, use: "Menus" },
  { token: "--r-2xl", px: 8, use: "Windows" },
] as const;

const SIZES = [
  ["Title bar", "--bar-h"],
  ["Tab, and a button in the bar", "--bar-item"],
  ["Page header", "--head-h"],
  ["Rail", "--rail-w"],
  ["Block tile", "--rail-tile"],
  ["Page list, until it is resized", "--list-w"],
  ["Side view of a record, until it is resized", "--beside-w"],
  ["Sheet inset from the window edge", "--inset"],
  ["Row in a list", "--row-h"],
  ["Menu entry", "--menu-h"],
  ["Table cell, above and below", "--cell-y"],
  ["Table head", "--th-h"],
  ["Line of facts", "--line-h"],
  ["List item", "--item-h"],
  ["Search result", "--result-h"],
  ["Large button", "--ctl-lg"],
  ["Button and field", "--ctl"],
  ["Small button", "--ctl-sm"],
  ["Between two controls", "--space-2"],
  ["Between fields, and page padding", "--space-4"],
  ["Between groups", "--space-6"],
] as const;

/** Every measure in both looks, read from the stylesheet. */
function Sizes() {
  const probe = useRef<HTMLDivElement>(null);
  const [values, setValues] = useState<string[][]>([]);
  useEffect(() => {
    // The page puts the system's class on the root after this effect, so it reads a frame later.
    const frame = requestAnimationFrame(() => {
      const styles = [...(probe.current?.children ?? [])].map((each) => getComputedStyle(each));
      setValues(
        SIZES.map(([, token]) => styles.map((style) => style.getPropertyValue(token).trim())),
      );
    });
    return () => cancelAnimationFrame(frame);
  }, []);
  return (
    <>
      <div ref={probe} hidden>
        <div data-look="default" />
        <div data-look="compact" />
      </div>
      <table className="w-full text-sm">
        <thead className="text-left text-xs text-text-2">
          <tr className="border-b border-hair">
            <th className="py-(--space-2) pr-4 font-normal">Part</th>
            <th className="py-(--space-2) pr-4 font-normal">Default</th>
            <th className="py-(--space-2) pr-4 font-normal">Compact</th>
            <th className="py-(--space-2) text-right font-normal">Token</th>
          </tr>
        </thead>
        <tbody>
          {SIZES.map(([what, token], index) => (
            <tr key={token} className="border-b border-hair last:border-0">
              <td className="py-(--space-2) pr-4 font-medium">{what}</td>
              <td className="py-(--space-2) pr-4 text-text-2">{values[index]?.[0]}</td>
              <td className="py-(--space-2) pr-4 text-text-2">{values[index]?.[1]}</td>
              <td className="py-(--space-2) text-right">
                <Token>{token}</Token>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

function Shape() {
  return (
    <Section
      id="shape"
      title="Shape and density"
      lead="Corners are tight and get one step rounder as a thing gets bigger. Rows are short, so a screen holds a working amount of data, and the Compact look holds more."
    >
      <Group title="Corners" note="Each corner is drawn at four times its size.">
        <div className="grid grid-cols-6 gap-4">
          {RADII.map((radius) => (
            <Figure key={radius.token} label={`${String(radius.px)}px`} token={radius.token}>
              <span
                aria-hidden
                style={{ borderTopLeftRadius: `calc(var(${radius.token}) * 4)` }}
                className="block h-16 border-t border-l border-hair-3 bg-(--wash)"
              />
              <span className="-mt-1 text-xs text-text-2">{radius.use}</span>
            </Figure>
          ))}
        </div>
      </Group>
      <Group
        title="Default and Compact"
        note="A person picks a look for the device in Settings. Compact takes back blank space and keeps type, icons, corners and colour. A phone always gets Default. The switch at the top of this page draws every part in either one."
      >
        <Sizes />
      </Group>
    </Section>
  );
}

// ---------------------------------------------------------------- depth

function Depth() {
  const box = "flex h-20 items-end p-3 text-text-2";
  return (
    <Section
      id="depth"
      title="Depth"
      lead="Raised surfaces have a hairline and a lit top edge, like a folded metal panel. Shadows are kept for what floats above the page."
    >
      <Stage className="grid grid-cols-4 gap-4">
        <Figure label="Sheet" token="surface-panel">
          <div className={cn(box, "rounded-(--r-panel) surface-panel")}>No shadow</div>
        </Figure>
        <Figure label="Card" token="surface-card">
          <div className={cn(box, "rounded-lg surface-card")}>1px contact shadow</div>
        </Figure>
        <Figure label="Raised" token="--sh-raise">
          <div className={cn(box, "rounded-lg surface-card shadow-(--sh-raise)")}>
            Home&apos;s search box
          </div>
        </Figure>
        <Figure label="Floating" token="surface-pop">
          <div className={cn(box, "rounded-xl surface-pop")}>Menus and windows</div>
        </Figure>
      </Stage>
    </Section>
  );
}

// ---------------------------------------------------------------- motion

const MOTION = [
  ["Hover", "No transition", "A fill changes at once."],
  ["Press", "150ms", "The control shrinks to 97%."],
  ["Menu or popover arrives", "150ms", "Fades in, 4px down, from 98%."],
  ["Window or side sheet arrives", "200ms", "Fades in and settles."],
  ["Anything leaves", "80ms", "A short fade."],
  ["Marking a change", "1200ms", "A wash that fades, once."],
  ["Lifting a block in the rail", "150ms", "A copy grows to 104% over a shadow. Its tile dims."],
  ["The line for a dragged block", "100ms", "It fades in, then glides from one gap to the next."],
  ["Dropping a block", "180ms", "The tiles change place once and the copy settles."],
] as const;

function Replay({ label, children }: { label: string; children: (run: number) => ReactNode }) {
  const [run, setRun] = useState(0);
  return (
    <div className="flex flex-col items-start gap-3">
      <Button variant="outline" size="sm" onClick={() => setRun((value) => value + 1)}>
        {label}
      </Button>
      <div className="h-24 w-full">{children(run)}</div>
    </div>
  );
}

function Motion() {
  return (
    <Section
      id="motion"
      title="Motion"
      lead="Motion answers what you did and then stops. Durations are short and one easing curve does the arriving. With reduced motion set on the system, movement becomes a fade."
    >
      <table className="w-full text-sm">
        <tbody>
          {MOTION.map(([what, time, how]) => (
            <tr key={what} className="border-b border-hair last:border-0">
              <td className="py-(--space-2) pr-4 font-medium">{what}</td>
              <td className="py-(--space-2) pr-4 whitespace-nowrap text-text-2 tabular-nums">
                {time}
              </td>
              <td className="py-2 text-text-2">{how}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <Group title="Try it">
        <div className="grid grid-cols-3 gap-6">
          <Replay label="Open a menu">
            {(run) =>
              run > 0 && (
                <div key={run} className="w-44 rounded-xl surface-pop p-1 pop-in">
                  <div className="flex h-(--row-h) items-center rounded-lg bg-(--wash-on) px-2">
                    Rename
                  </div>
                  <div className="flex h-(--row-h) items-center rounded-lg px-2">Duplicate</div>
                  <div className="flex h-(--row-h) items-center rounded-lg px-2">Move to</div>
                </div>
              )
            }
          </Replay>
          <Replay label="Open a window">
            {(run) =>
              run > 0 && (
                <div key={run} className="w-full rounded-2xl surface-pop p-4 window-in">
                  <p className="font-semibold">Invite a teammate</p>
                  <p className="text-text-2">They get an email with a link.</p>
                </div>
              )
            }
          </Replay>
          <Replay label="Mark a change">
            {(run) => (
              <div
                key={run}
                className={cn(
                  "flex h-10 items-center justify-between rounded-lg border border-hair px-3",
                  run > 0 && "flash",
                )}
              >
                <span className="font-medium">Lumen &amp; Rye</span>
                <span className="text-text-2">Negotiation</span>
              </div>
            )}
          </Replay>
        </div>
      </Group>
    </Section>
  );
}

// ---------------------------------------------------------------- rules

const DO = [
  "Put a new screen on the sheet and build it from rows, tables and cards.",
  "Use a wash for hover, selected and pressed, on any surface.",
  "Take a colour from the palette, at the strength its job needs: paint, mark or ink.",
  "Keep orange for what needs the person.",
  "Use weight before size to set one line above another.",
  "Give every control a visible keyboard ring.",
];

const DONT = [
  "Add a pattern, a texture, a gradient wash or an illustration behind content.",
  "Animate a hover, or move anything the person did not act on.",
  "Use colour for decoration, or fill the main button with it.",
  "Pick a grey by hand for a border or a state.",
  "Stack cards inside cards, or add a shadow to something that does not float.",
  "Write in capitals, or put a label above a heading.",
];

function Rules() {
  return (
    <Section
      id="rules"
      title="Rules"
      lead="The short list to check a new screen against. DESIGN.md at the repository root has the full rules."
    >
      <div className="grid grid-cols-2 gap-10">
        <div>
          <h3 className="mb-2 flex items-center gap-2 font-semibold">
            <span className="size-1.5 rounded-full bg-mark-green" />
            Do
          </h3>
          <ul className="flex flex-col">
            {DO.map((rule) => (
              <li key={rule} className="border-b border-hair py-2 text-text-2 last:border-0">
                {rule}
              </li>
            ))}
          </ul>
        </div>
        <div>
          <h3 className="mb-2 flex items-center gap-2 font-semibold">
            <span className="size-1.5 rounded-full bg-mark-red" />
            Do not
          </h3>
          <ul className="flex flex-col">
            {DONT.map((rule) => (
              <li key={rule} className="border-b border-hair py-2 text-text-2 last:border-0">
                {rule}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </Section>
  );
}
