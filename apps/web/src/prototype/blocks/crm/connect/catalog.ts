// PROTOTYPE ONLY. The apps a workspace can connect. Google is what native blocks need first. The rest
// brings tools to automations. Whoever connects one sees the app and never the protocol behind it.
import { appOf, type App } from "../../../apps";
import type { Can } from "./store";

export type Connectable = { id: string; name: string; logo: App; about: string; also: string };

const ABOUT: [id: string, about: string, name?: string][] = [
  ["gmail", "Mail, calendar and files", "Google"],
  ["slack", "Channels and messages"],
  ["notion", "Pages and databases"],
  ["linear", "Issues and projects"],
  ["github", "Repositories and issues"],
  ["stripe", "Customers and payments"],
  ["clickup", "Tasks and documents"],
  ["asana", "Tasks and projects"],
  ["google-ads", "Campaigns and results"],
];
export const CONNECTABLE: Connectable[] = ABOUT.flatMap(([id, about, name]) => {
  const logo = appOf(id);
  return logo
    ? [
        {
          id,
          about,
          logo,
          name: name ?? logo.name,
          also: id === "gmail" ? "gmail calendar drive" : "",
        },
      ]
    : [];
});
export const connectable = (id: string): Connectable | undefined =>
  CONNECTABLE.find((app) => app.id === id);

/** What Google is asked for, in Google's own terms, and what it is called here. */
export const CAN: Record<Can, { name: string; wishes: string[] }> = {
  mail: { name: "Mail", wishes: ["Read your email", "Send email as you"] },
  calendar: { name: "Calendar", wishes: ["See and change your calendar"] },
  drive: { name: "Drive", wishes: ["See your files in Google Drive"] },
};

/** What an automation can be given. Three of them are one Google account. */
export type Tool = { id: string; name: string; logo: App; app: string; can?: Can };
const GOOGLE: [string, Can][] = [
  ["gmail", "mail"],
  ["google-calendar", "calendar"],
  ["google-drive", "drive"],
];
export const TOOLS: Tool[] = [
  ...GOOGLE.flatMap(([id, can]): Tool[] => {
    const logo = appOf(id);
    return logo ? [{ id, name: logo.name, logo, app: "gmail", can }] : [];
  }),
  ...CONNECTABLE.filter((app) => app.id !== "gmail").map(({ id, name, logo }): Tool => ({
    id,
    name,
    logo,
    app: id,
  })),
];
