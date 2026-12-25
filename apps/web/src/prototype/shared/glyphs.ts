// PROTOTYPE ONLY. The icons and colours someone can pick for an external block, as in the live app.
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

export const GLYPHS: { id: string; label: string; icon: LucideIcon }[] = [
  { id: "contacts", label: "Contacts", icon: Contact },
  { id: "building", label: "Building", icon: Building2 },
  { id: "mail", label: "Mail", icon: Mail },
  { id: "chat", label: "Chat", icon: MessageCircle },
  { id: "phone", label: "Phone", icon: Phone },
  { id: "calendar", label: "Calendar", icon: Calendar },
  { id: "megaphone", label: "Megaphone", icon: Megaphone },
  { id: "chart", label: "Chart", icon: ChartNoAxesColumn },
  { id: "money", label: "Money", icon: Wallet },
  { id: "cart", label: "Cart", icon: ShoppingCart },
  { id: "document", label: "Document", icon: FileText },
  { id: "folder", label: "Folder", icon: Folder },
  { id: "book", label: "Book", icon: BookOpen },
  { id: "tasks", label: "Tasks", icon: ListChecks },
  { id: "code", label: "Code", icon: CodeXml },
  { id: "support", label: "Support", icon: LifeBuoy },
  { id: "globe", label: "Globe", icon: Globe },
];

export const glyphIcon = (id: string | null): LucideIcon | undefined =>
  GLYPHS.find((glyph) => glyph.id === id)?.icon;

/** The palette in the order it is offered. The hue names the colour, see shared/identity.tsx. */
export const PAINTS: { label: string; hue: number }[] = [
  { label: "Blue", hue: 250 },
  { label: "Teal", hue: 200 },
  { label: "Green", hue: 152 },
  { label: "Amber", hue: 84 },
  { label: "Orange", hue: 50 },
  { label: "Red", hue: 27 },
  { label: "Pink", hue: 345 },
  { label: "Violet", hue: 292 },
  { label: "Slate", hue: 0 },
];
