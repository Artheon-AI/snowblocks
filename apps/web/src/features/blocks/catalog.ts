import type { components } from "@snowblocks/api-client";
import {
  BookOpen,
  Building2,
  Calendar,
  ChartNoAxesColumn,
  CodeXml,
  Contact,
  FileText,
  Folder,
  Globe,
  LifeBuoy,
  ListChecks,
  Mail,
  Megaphone,
  MessageCircle,
  Phone,
  ShoppingCart,
  Wallet,
  type LucideIcon,
} from "lucide-react";

import type { Block } from "@/sync/types";

export type Glyph = components["schemas"]["Glyph"];
export type Paint = components["schemas"]["Paint"];

export const paints: Record<Paint, string> = {
  blue: "Blue",
  teal: "Teal",
  green: "Green",
  amber: "Amber",
  orange: "Orange",
  red: "Red",
  pink: "Pink",
  violet: "Violet",
  slate: "Slate",
};
/** The first colour that no block has yet. */
export const freePaint = (blocks: Pick<Block, "paint">[] = []) =>
  (Object.keys(paints) as Paint[]).find((one) => !blocks.some(({ paint }) => paint === one)) ??
  "blue";
/** The symbols. A logo is no symbol, and belongs to the app that a block stands for. */
export type Symbol = Exclude<Glyph, "logo">;
export const glyphs: Record<Symbol, { label: string; icon: LucideIcon }> = {
  contacts: { label: "Contacts", icon: Contact },
  building: { label: "Building", icon: Building2 },
  mail: { label: "Mail", icon: Mail },
  chat: { label: "Chat", icon: MessageCircle },
  phone: { label: "Phone", icon: Phone },
  calendar: { label: "Calendar", icon: Calendar },
  megaphone: { label: "Megaphone", icon: Megaphone },
  chart: { label: "Chart", icon: ChartNoAxesColumn },
  money: { label: "Money", icon: Wallet },
  cart: { label: "Cart", icon: ShoppingCart },
  document: { label: "Document", icon: FileText },
  folder: { label: "Folder", icon: Folder },
  book: { label: "Book", icon: BookOpen },
  tasks: { label: "Tasks", icon: ListChecks },
  code: { label: "Code", icon: CodeXml },
  support: { label: "Support", icon: LifeBuoy },
  globe: { label: "Globe", icon: Globe },
};

/** Says in words what a dashed tile shows. */
export const progressNames = { saving: "Saving…", unconfirmed: "Not confirmed" };

/** The host a block leads to, which tells apart blocks with the same name. */
export function hostOf({ destination }: Block) {
  return URL.parse(destination)?.host ?? destination;
}
