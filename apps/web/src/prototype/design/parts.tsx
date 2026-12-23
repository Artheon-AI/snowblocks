// PROTOTYPE ONLY. Small pieces the design page is laid out with. They carry no design of their
// own: every colour, size and radius comes from theme.css.
import { createContext, useContext, type ReactNode } from "react";

import { cn } from "@/lib/utils";

/** The theme in use, so a token's value is read again when it changes. */
export const ThemeContext = createContext<"light" | "dark">("light");

/** A token's value as the stylesheet declares it, for the theme in use. */
export function TokenValue({ name }: { name: string }) {
  useContext(ThemeContext);
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return <>{value.replaceAll(/\s+/g, " ")}</>;
}

export function Section({
  id,
  title,
  lead,
  children,
}: {
  id: string;
  title: string;
  lead: ReactNode;
  children: ReactNode;
}) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="scroll-mt-8">
      <h2 id={`${id}-title`} className="type-title text-xl">
        {title}
      </h2>
      <p className="mt-1.5 max-w-[66ch] text-base text-text-2">{lead}</p>
      <div className="mt-(--space-6) flex flex-col gap-(--space-8)">{children}</div>
    </section>
  );
}

/** One group of examples under a small heading, with an optional rule beside it. */
export function Group({
  title,
  note,
  children,
  className,
}: {
  title: string;
  note?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div>
      <div className="mb-(--space-3) flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
        <h3 className="text-sm font-semibold">{title}</h3>
        {note && <p className="max-w-[70ch] text-sm text-text-2">{note}</p>}
      </div>
      <div className={className}>{children}</div>
    </div>
  );
}

/** A token's name, set in the mono face. */
export function Token({ children }: { children: ReactNode }) {
  return <code className="text-xs whitespace-nowrap text-text-2">{children}</code>;
}

/** A row of a token table: what it is, its token and its value. */
export function TokenRow({
  swatch,
  name,
  token,
  children,
}: {
  swatch?: ReactNode;
  name: string;
  token: string;
  children?: ReactNode;
}) {
  return (
    <tr className="border-b border-hair last:border-0">
      <td className="w-10 py-(--space-2) pr-3">{swatch}</td>
      <td className="py-(--space-2) pr-4 font-medium whitespace-nowrap">{name}</td>
      <td className="py-(--space-2) pr-4 text-text-2">{children}</td>
      <td className="py-(--space-2) pr-4">
        <Token>{token}</Token>
      </td>
      <td className="py-(--space-2) text-right">
        <Token>
          <TokenValue name={token} />
        </Token>
      </td>
    </tr>
  );
}

export function TokenTable({ children }: { children: ReactNode }) {
  return (
    <table className="w-full text-sm">
      <tbody>{children}</tbody>
    </table>
  );
}

/** A square of one surface or colour. */
export function Chip({ className, style }: { className?: string; style?: React.CSSProperties }) {
  return (
    <span
      aria-hidden
      style={style}
      className={cn("block size-7 rounded-md border border-hair", className)}
    />
  );
}

/** An example with its name and token underneath. */
export function Figure({
  label,
  token,
  children,
  className,
}: {
  label: string;
  token?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <figure className={cn("flex flex-col gap-2", className)}>
      {children}
      <figcaption className="flex flex-col">
        <span className="text-sm font-medium">{label}</span>
        {token && <Token>{token}</Token>}
      </figcaption>
    </figure>
  );
}

/** A piece of the window to show parts on: the frame, with room for a sheet inside it. */
export function Stage({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn("rounded-lg border border-hair bg-frame p-(--space-4)", className)}>
      {children}
    </div>
  );
}
