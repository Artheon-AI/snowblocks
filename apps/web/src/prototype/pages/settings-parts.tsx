// PROTOTYPE ONLY. Small pieces shared by the settings pages, the setup flows and the dialogs:
// titled sections, groups of rows, a select and a segmented control with their own state, and
// the Snowblocks MCP settings with a copy button.
//
// The "Settings page layout" tweak lives here, so a settings page is written once:
// - "rows": label and description left, control right, in bordered groups (Linear, Notion).
// - "cards": one card per topic with stacked fields and its own Save in the footer (Vercel).
// - "split": section title and description in a left column, stacked fields in a right column
//   (Stripe and many dashboards).
// A page is `Section`s. A section holds `Rows` of `SettingRow`, a `List` of `ListRow`, or `Facts`.
import { Check, Copy } from "lucide-react";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";

import { cn } from "@/lib/utils";

import type { Instance } from "../data";
import { useTweak } from "../tweaks";
import { Button } from "../ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "../ui/card";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldTitle,
} from "../ui/field";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../ui/select";
import { ToggleGroup, ToggleGroupItem } from "../ui/toggle-group";

// ---------------------------------------------------------------- layout

export type FormLayout = "rows" | "cards" | "split";

export function useFormLayout(): FormLayout {
  const value = useTweak("settings-form");
  return value === "cards" || value === "split" ? value : "rows";
}

/** How wide a settings page may grow. Two columns need more room than one. */
export function useFormWidth(): string {
  return useFormLayout() === "split" ? "max-w-[58rem]" : "max-w-[42rem]";
}

/** The sections of one settings page, spaced the way the layout asks. */
export function Sections({ children }: { children: ReactNode }) {
  const layout = useFormLayout();
  return (
    <div
      className={cn(
        "flex flex-col",
        layout === "rows" && "gap-9",
        layout === "cards" && "gap-5",
        layout === "split" && "gap-8",
      )}
    >
      {children}
    </div>
  );
}

const ToneContext = createContext<"default" | "danger">("default");

/** A titled group of settings: a heading and a box, a card, or two columns. */
export function Section({
  title,
  description,
  action,
  save,
  tone = "default",
  children,
  className,
}: {
  title?: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  /**
   * The section holds fields a person edits. In the "cards" layout it gets a footer with this
   * line and a Save button. In the other layouts changes are kept as they are made.
   */
  save?: string;
  /** "danger" for things that cannot be undone. */
  tone?: "default" | "danger";
  children: ReactNode;
  className?: string;
}) {
  const layout = useFormLayout();
  const hasHead = title !== undefined || action !== undefined;

  if (layout === "cards") {
    return (
      <ToneContext.Provider value={tone}>
        <Card className={cn(tone === "danger" && "ring-destructive/30", className)}>
          {hasHead && (
            <CardHeader>
              {title !== undefined && (
                <CardTitle role="heading" aria-level={3}>
                  {title}
                </CardTitle>
              )}
              {description !== undefined && (
                <CardDescription className="text-pretty">{description}</CardDescription>
              )}
              {action !== undefined && (
                <CardAction className="flex items-center gap-2">{action}</CardAction>
              )}
            </CardHeader>
          )}
          <CardContent className="@container/settings flex flex-col gap-4">{children}</CardContent>
          {save !== undefined && (
            <CardFooter className="flex-wrap justify-between gap-3">
              <p className="text-[13px] text-pretty text-muted-foreground">{save}</p>
              <Button size="sm" className="shrink-0" onClick={() => toast("Saved")}>
                Save
              </Button>
            </CardFooter>
          )}
        </Card>
      </ToneContext.Provider>
    );
  }

  if (layout === "split") {
    return (
      <ToneContext.Provider value={tone}>
        <section
          className={cn(
            "grid gap-x-10 gap-y-4 border-t pt-8 @2xl/settings:grid-cols-[minmax(0,15rem)_minmax(0,1fr)]",
            className,
          )}
        >
          <div className="flex flex-col items-start gap-1">
            {title !== undefined && <h3 className="text-sm font-semibold">{title}</h3>}
            {description !== undefined && (
              <p className="text-[13px] leading-normal text-pretty text-muted-foreground">
                {description}
              </p>
            )}
            {action !== undefined && <div className="mt-2 flex items-center gap-2">{action}</div>}
          </div>
          <div className="@container/settings flex min-w-0 flex-col gap-4">{children}</div>
        </section>
      </ToneContext.Provider>
    );
  }

  return (
    <ToneContext.Provider value={tone}>
      <section className={cn("flex flex-col gap-3", className)}>
        {hasHead && (
          <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2.5">
            <div className="flex min-w-[min(100%,16rem)] flex-1 flex-col gap-0.5">
              {title !== undefined && <h3 className="text-sm font-semibold">{title}</h3>}
              {description !== undefined && (
                <p className="text-sm text-pretty text-muted-foreground">{description}</p>
              )}
            </div>
            {action !== undefined && (
              <div className="flex shrink-0 items-center gap-2">{action}</div>
            )}
          </div>
        )}
        {children}
      </section>
    </ToneContext.Provider>
  );
}

/**
 * What holds a group of rows together. A box in "rows". In "cards" and "split" the card or the
 * column already frames the group, so only the hairlines between rows remain.
 */
function useGroupClass(): string {
  const layout = useFormLayout();
  const tone = useContext(ToneContext);
  if (layout === "rows") {
    return cn("divide-y rounded-lg border *:px-4", tone === "danger" && "border-destructive/30");
  }
  return "divide-y *:first:pt-0 *:last:pb-0";
}

/** Rows that each show something: a person, a block, a state. */
export function List({ children, className }: { children: ReactNode; className?: string }) {
  const group = useGroupClass();
  return <ul className={cn("flex flex-col", group, className)}>{children}</ul>;
}

/** Rows that each hold one setting. */
export function Rows({ children, className }: { children: ReactNode; className?: string }) {
  const layout = useFormLayout();
  const group = useGroupClass();
  return (
    <FieldGroup className={cn(layout === "rows" ? cn("gap-0", group) : "gap-5", className)}>
      {children}
    </FieldGroup>
  );
}

/** Things that are true and cannot be changed here, as label and value. */
export function Facts({ rows }: { rows: [label: string, value: ReactNode][] }) {
  const group = useGroupClass();
  return (
    <dl className={cn("flex flex-col", group)}>
      {rows.map(([label, value]) => (
        <div
          key={label}
          className="flex min-h-10 flex-wrap items-center justify-between gap-x-6 gap-y-1 py-2"
        >
          <dt className="shrink-0 text-muted-foreground">{label}</dt>
          <dd className="min-w-0 text-right">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function ListRow({
  media,
  title,
  description,
  children,
  inline = false,
  className,
}: {
  media?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  /** Controls at the end of the row. In a narrow column they move under the text. */
  children?: ReactNode;
  /** Keep what is at the end on the same line even in a narrow column (a word, a time). */
  inline?: boolean;
  className?: string;
}) {
  const hasMedia = media !== undefined;
  const hasEnd = children !== undefined;
  return (
    <li
      className={cn(
        "grid min-h-12 items-center gap-x-3 gap-y-2 py-2.5",
        hasMedia ? "grid-cols-[auto_minmax(0,1fr)]" : "grid-cols-[minmax(0,1fr)]",
        hasEnd &&
          inline &&
          (hasMedia ? "grid-cols-[auto_minmax(0,1fr)_auto]" : "grid-cols-[minmax(0,1fr)_auto]"),
        hasEnd &&
          !inline &&
          (hasMedia
            ? "@md/settings:grid-cols-[auto_minmax(0,1fr)_auto]"
            : "@md/settings:grid-cols-[minmax(0,1fr)_auto]"),
        className,
      )}
    >
      {hasMedia && <div className="flex">{media}</div>}
      <div className="flex min-w-0 flex-col gap-0.5">
        <div className="flex min-w-0 items-center gap-2 font-medium">{title}</div>
        {description !== undefined && (
          <div className="text-[13px] leading-snug text-pretty text-muted-foreground">
            {description}
          </div>
        )}
      </div>
      {hasEnd && (
        <div
          className={cn(
            "flex flex-wrap items-center gap-2",
            inline ? "justify-self-end" : "@md/settings:justify-self-end",
            !inline && hasMedia && "col-start-2 @md/settings:col-start-3",
          )}
        >
          {children}
        </div>
      )}
    </li>
  );
}

/**
 * One setting: what it is, then its control.
 * In "rows" they sit side by side when there is room. In "cards" and "split" the control goes
 * under the text, as in a form. A row that is `inline` (a switch, a button, a state) keeps its
 * control at the end of the line in every layout.
 */
export function SettingRow({
  id,
  label,
  description,
  children,
  inline = false,
  wide = false,
  className,
}: {
  /** Id of the control, so the label points at it. Omit for groups such as a segmented control. */
  id?: string;
  label: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  inline?: boolean;
  /** The control is a text field and wants room. */
  wide?: boolean;
  className?: string;
}) {
  const layout = useFormLayout();
  const text = (
    <FieldContent>
      {id ? <FieldLabel htmlFor={id}>{label}</FieldLabel> : <FieldTitle>{label}</FieldTitle>}
      {description !== undefined && <FieldDescription>{description}</FieldDescription>}
    </FieldContent>
  );

  if (layout !== "rows" && !inline) {
    return (
      <Field className={cn("gap-2", className)}>
        {text}
        <div className={cn("flex flex-wrap items-center gap-2", wide && "max-w-md")}>
          {children}
        </div>
      </Field>
    );
  }

  return (
    <Field
      orientation={inline ? "horizontal" : "responsive"}
      className={cn(
        "gap-x-6 gap-y-2.5",
        layout === "rows" && "py-3",
        // A label alone sits level with its control. With a description it aligns to the top.
        description === undefined && (inline ? "items-center!" : "@md/field-group:items-center!"),
        className,
      )}
    >
      {text}
      <div className={cn("flex flex-wrap items-center gap-2", wide && "@md/field-group:w-72!")}>
        {children}
      </div>
    </Field>
  );
}

/** A dot and a word for a state. The word carries the meaning; the dot only helps scanning. */
export function Status({
  tone,
  children,
  className,
}: {
  tone: "success" | "warning" | "danger" | "muted";
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 text-[13px] whitespace-nowrap",
        tone === "muted" ? "text-muted-foreground" : "text-foreground",
        className,
      )}
    >
      <span
        aria-hidden
        className={cn(
          "size-1.5 rounded-full",
          tone === "success" && "bg-success",
          tone === "warning" && "bg-warning",
          tone === "danger" && "bg-destructive",
          tone === "muted" && "bg-muted-foreground/50",
        )}
      />
      {children}
    </span>
  );
}

// ---------------------------------------------------------------- controls

export type Option = { value: string; label: string };

/** A select that keeps its own value unless you pass one. */
export function Pick({
  id,
  value,
  defaultValue,
  onChange,
  options,
  size = "default",
  label,
  disabled = false,
  className,
}: {
  id?: string;
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
  options: Option[];
  size?: "sm" | "default";
  /** Accessible name when no visible label points at the control. */
  label?: string;
  disabled?: boolean;
  className?: string;
}) {
  const [inner, setInner] = useState(defaultValue ?? options[0]?.value ?? "");
  const current = value ?? inner;
  return (
    <Select
      items={options}
      value={current}
      disabled={disabled}
      onValueChange={(next) => {
        if (typeof next !== "string") return;
        setInner(next);
        onChange?.(next);
      }}
    >
      <SelectTrigger
        size={size}
        className={cn("min-w-32", className)}
        {...(id ? { id } : {})}
        {...(label ? { "aria-label": label } : {})}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent align="end" alignItemWithTrigger={false}>
        <SelectGroup>
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  );
}

/** Two to four choices side by side. Keeps its own value unless you pass one. */
export function Segmented({
  value,
  defaultValue,
  onChange,
  options,
  label,
  className,
}: {
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
  options: Option[];
  label: string;
  className?: string;
}) {
  const [inner, setInner] = useState(defaultValue ?? options[0]?.value ?? "");
  const current = value ?? inner;
  return (
    <ToggleGroup
      aria-label={label}
      variant="outline"
      spacing={0}
      value={[current]}
      onValueChange={(next) => {
        const picked = next[0];
        if (typeof picked !== "string") return;
        setInner(picked);
        onChange?.(picked);
      }}
      {...(className ? { className } : {})}
    >
      {options.map((option) => (
        <ToggleGroupItem key={option.value} value={option.value} className="px-3">
          {option.label}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}

export function CopyButton({
  text,
  label = "Copy",
  variant = "outline",
  size = "sm",
  onCopied,
  className,
}: {
  text: string;
  label?: string;
  variant?: "outline" | "ghost" | "default" | "secondary";
  size?: "xs" | "sm" | "default";
  onCopied?: () => void;
  className?: string;
}) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
  return (
    <Button
      type="button"
      variant={variant}
      size={size}
      onClick={() => {
        // The clipboard can be refused inside the device frame. The prototype carries on.
        try {
          void navigator.clipboard.writeText(text).catch(() => undefined);
        } catch {
          // Nothing to do.
        }
        setCopied(true);
        onCopied?.();
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => setCopied(false), 1800);
      }}
      {...(className ? { className } : {})}
    >
      {copied ? <Check data-icon="inline-start" /> : <Copy data-icon="inline-start" />}
      <span aria-live="polite">{copied ? "Copied" : label}</span>
    </Button>
  );
}

/** Text to copy, shown as it will be pasted. */
export function CodeBlock({
  title,
  code,
  copyLabel = "Copy",
  prose = false,
  onCopied,
  className,
}: {
  title: ReactNode;
  code: string;
  copyLabel?: string;
  /** True for text meant to be read as a sentence (a prompt), false for code. */
  prose?: boolean;
  onCopied?: () => void;
  className?: string;
}) {
  return (
    <div className={cn("overflow-hidden rounded-lg border bg-muted/40", className)}>
      <div className="flex h-9 items-center justify-between gap-2 border-b pr-1.5 pl-3">
        <span className="truncate text-xs text-muted-foreground">{title}</span>
        <CopyButton
          text={code}
          label={copyLabel}
          variant="ghost"
          size="xs"
          {...(onCopied ? { onCopied } : {})}
        />
      </div>
      {prose ? (
        <p className="p-3 text-sm leading-relaxed text-pretty select-all">{code}</p>
      ) : (
        <pre className="overflow-x-auto p-3 font-mono text-xs leading-relaxed select-all">
          <code>{code}</code>
        </pre>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- Snowblocks MCP

export function mcpUrl(instance: Instance): string {
  return instance.kind === "local" ? "http://localhost:4680/mcp" : `https://${instance.host}/mcp`;
}

export function mcpSettings(instance: Instance): string {
  return JSON.stringify(
    { mcpServers: { snowblocks: { type: "http", url: mcpUrl(instance) } } },
    null,
    2,
  );
}

/** The settings a person pastes into their own agent to connect it through Snowblocks MCP. */
export function McpSettings({
  instance,
  onCopied,
  className,
}: {
  instance: Instance;
  onCopied?: () => void;
  className?: string;
}) {
  return (
    <CodeBlock
      title="Snowblocks MCP settings"
      code={mcpSettings(instance)}
      copyLabel="Copy settings"
      {...(onCopied ? { onCopied } : {})}
      {...(className ? { className } : {})}
    />
  );
}
