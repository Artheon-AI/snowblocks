// PROTOTYPE ONLY. Small pieces shared by the settings pages and the dialogs: titled sections,
// groups of rows, a select and a segmented control with their own state, and the Snowblocks MCP
// settings with a copy button.
//
// A settings page is `Section`s: a heading, and under it one card of rows with a hairline between
// them. A row says what it is on the left and holds its control on the right. In a narrow window
// the controls move under the text and take the full width.
import { Check, Copy } from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";

import { cn } from "@/lib/utils";

import type { Instance } from "../data";
import { Button } from "../ui/button";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../ui/select";

// ---------------------------------------------------------------- layout

/** The surface settings lie on. */
export function SettingsCard({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("surface-card rounded-xl px-(--space-4)", className)}>{children}</div>;
}

/** One topic: its heading, an action beside that, and a card. */
export function Section({
  title,
  text,
  action,
  children,
  bare = false,
}: {
  title: ReactNode;
  /** One line under the heading, for what a name alone cannot say. */
  text?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  /** The children bring cards of their own. */
  bare?: boolean;
}) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="flex flex-col gap-(--space-3)">
      <div
        className={cn(
          "flex items-center justify-between gap-3",
          action !== undefined && "min-h-(--ctl)",
        )}
      >
        <div className="flex flex-col gap-1">
          <h2 id={id} className="type-title text-lg">
            {title}
          </h2>
          {text !== undefined && <p className="text-pretty text-text-2">{text}</p>}
        </div>
        {action}
      </div>
      {bare ? children : <SettingsCard>{children}</SettingsCard>}
    </section>
  );
}

/** Rows with a hairline between them. */
export function List({
  children,
  label,
  className,
}: {
  children: ReactNode;
  label?: string;
  className?: string;
}) {
  return (
    <ul aria-label={label} className={cn("divide-y divide-hair", className)}>
      {children}
    </ul>
  );
}

/** What a card says when it has no rows. */
export function Nothing({ children }: { children: ReactNode }) {
  return <p className="py-(--space-4) text-pretty text-text-2">{children}</p>;
}

/** What just happened to something in the card. */
export function Notice({ children }: { children: ReactNode }) {
  return (
    <div role="status">
      {children && (
        <p className="border-t border-hair py-(--space-3) text-pretty wrap-anywhere text-text-2">
          {children}
        </p>
      )}
    </div>
  );
}

/** Things that are true and cannot be changed here, as label and value. */
export function Facts({ rows }: { rows: [label: string, value: ReactNode][] }) {
  return (
    <dl className="divide-y divide-hair">
      {rows.map(([label, value]) => (
        <div
          key={label}
          className="flex min-h-(--item-h) items-center justify-between gap-4 py-(--space-2-5)"
        >
          <dt>{label}</dt>
          <dd className="min-w-0 text-right font-medium wrap-anywhere">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function ListRow({
  media,
  title,
  note,
  description,
  children,
  inline = false,
  roomy = false,
}: {
  media?: ReactNode;
  title: ReactNode;
  /** A small second line, such as a date or a state. */
  note?: ReactNode;
  /** A second line that says something, in the size of the text. */
  description?: ReactNode;
  /** Controls at the end of the row. In a narrow window they move under the text. */
  children?: ReactNode;
  /** Keep what is at the end on the same line even then (a word, a switch, an icon). */
  inline?: boolean;
  /** A row that says a sentence, with a little more room around it. */
  roomy?: boolean;
}) {
  return (
    <li
      className={cn(
        "flex min-h-(--item-h) items-center gap-x-3 gap-y-(--space-2)",
        roomy ? "py-(--space-3)" : "py-(--space-2-5)",
        !inline && "flex-wrap",
      )}
    >
      {media !== undefined && <div className="flex shrink-0">{media}</div>}
      <div className={cn("min-w-0 flex-1", !inline && (media === undefined ? "basis-52" : ""))}>
        <div className="flex min-w-0 items-baseline gap-2 font-medium wrap-anywhere">{title}</div>
        {note !== undefined && (
          <div className="text-xs text-pretty wrap-anywhere text-text-2">{note}</div>
        )}
        {description !== undefined && (
          <div className="text-pretty wrap-anywhere text-text-2">{description}</div>
        )}
      </div>
      {children !== undefined && (
        <div
          className={cn(
            "flex items-center gap-2",
            inline
              ? "shrink-0"
              : cn("max-sm:w-full max-sm:*:flex-1", media !== undefined && "max-sm:pl-10"),
          )}
        >
          {children}
        </div>
      )}
    </li>
  );
}

/** One setting: its name, and its control at the end of the line. */
export function SettingRow({
  id,
  label,
  description,
  children,
  wide = false,
  roomy = false,
}: {
  /** Id of the control, so the label points at it. Omit for groups such as a segmented control. */
  id?: string;
  label: ReactNode;
  /** Only for what a person has to know before they change it. */
  description?: ReactNode;
  children: ReactNode;
  /** The control is a text field and wants room. */
  wide?: boolean;
  /** One of the few choices that change how all of it looks. */
  roomy?: boolean;
}) {
  return (
    <li
      className={cn(
        "flex min-h-(--item-h) flex-wrap items-center justify-between gap-x-6 gap-y-(--space-2)",
        roomy ? "py-(--space-4)" : "py-(--space-2-5)",
      )}
    >
      <div className="min-w-0">
        {id ? <label htmlFor={id}>{label}</label> : <p>{label}</p>}
        {description !== undefined && (
          <p className="text-xs text-pretty text-text-2">{description}</p>
        )}
      </div>
      <div
        className={cn("flex min-w-0 items-center gap-2", wide && "w-full sm:max-w-64 sm:flex-1")}
      >
        {children}
      </div>
    </li>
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
        "inline-flex shrink-0 items-center gap-1.5 text-sm whitespace-nowrap",
        tone === "muted" ? "text-muted-foreground" : "text-foreground",
        className,
      )}
    >
      <span
        aria-hidden
        className={cn(
          "size-1.5 rounded-full",
          tone === "success" && "bg-mark-green",
          tone === "warning" && "bg-mark-amber",
          tone === "danger" && "bg-mark-red",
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
  const name = useId();
  const [inner, setInner] = useState(defaultValue ?? options[0]?.value ?? "");
  const current = value ?? inner;
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={cn("flex w-fit rounded-lg bg-(--wash) p-0.5", className)}
    >
      {options.map((option) => (
        <label
          key={option.value}
          className="flex h-(--ctl-sm) cursor-pointer items-center rounded-md px-3 whitespace-nowrap has-checked:bg-panel has-checked:font-medium has-checked:shadow-(--sh-card) has-focus-visible:outline-2"
        >
          <input
            type="radio"
            className="sr-only"
            name={name}
            checked={current === option.value}
            onChange={() => {
              setInner(option.value);
              onChange?.(option.value);
            }}
          />
          {option.label}
        </label>
      ))}
    </div>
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
    <div className={cn("overflow-hidden rounded-lg border bg-(--wash)", className)}>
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
        <p className="p-(--space-3) text-sm leading-relaxed text-pretty select-all">{code}</p>
      ) : (
        <pre className="overflow-x-auto p-(--space-3) font-mono text-xs leading-relaxed select-all">
          <code>{code}</code>
        </pre>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- Snowblocks MCP

/** Where an instance answers. */
export const originOf = (instance: Instance): string =>
  instance.kind === "local" ? "http://localhost:4680" : `https://${instance.host}`;

export const mcpUrl = (instance: Instance): string => `${originOf(instance)}/mcp`;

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
