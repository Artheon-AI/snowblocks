// PROTOTYPE ONLY. Small pieces shared by the settings pages, the setup flows and the dialogs:
// titled sections, hairline lists, a select and a segmented control with their own state, and
// the Snowblocks MCP settings with a copy button.
import { Check, Copy } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { cn } from "@/lib/utils";

import type { Instance } from "../data";
import { Button } from "../ui/button";
import { Field, FieldContent, FieldDescription, FieldLabel, FieldTitle } from "../ui/field";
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

/** A titled group of settings. Sections are separated by space, not by boxes. */
export function Section({
  title,
  description,
  action,
  children,
  className,
}: {
  title?: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("flex flex-col gap-3", className)}>
      {(title !== undefined || action !== undefined) && (
        <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2.5">
          <div className="flex min-w-[min(100%,16rem)] flex-1 flex-col gap-0.5">
            {title !== undefined && <h3 className="text-sm font-semibold">{title}</h3>}
            {description !== undefined && (
              <p className="text-sm text-pretty text-muted-foreground">{description}</p>
            )}
          </div>
          {action !== undefined && <div className="flex shrink-0 items-center gap-2">{action}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

/** A list with hairlines between rows and above and below it. */
export function List({ children, className }: { children: ReactNode; className?: string }) {
  return <ul className={cn("flex flex-col divide-y border-y", className)}>{children}</ul>;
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
            "flex items-center gap-2",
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
 * One setting: what it is, then its control. Side by side when there is room. In a narrow column
 * the control moves under the text, unless it is `inline` (a switch stays at the end of the line).
 */
export function SettingRow({
  id,
  label,
  description,
  children,
  inline = false,
  className,
}: {
  /** Id of the control, so the label points at it. Omit for groups such as a segmented control. */
  id?: string;
  label: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  inline?: boolean;
  className?: string;
}) {
  return (
    <Field
      orientation={inline ? "horizontal" : "responsive"}
      className={cn(
        "gap-x-4 gap-y-2.5 py-3",
        // A label alone sits level with its control. With a description it aligns to the top.
        description === undefined && (inline ? "items-center!" : "@md/field-group:items-center!"),
        className,
      )}
    >
      <FieldContent>
        {id ? <FieldLabel htmlFor={id}>{label}</FieldLabel> : <FieldTitle>{label}</FieldTitle>}
        {description !== undefined && <FieldDescription>{description}</FieldDescription>}
      </FieldContent>
      <div className="flex shrink-0 items-center gap-2">{children}</div>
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
