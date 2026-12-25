import { apps } from "@catalog/apps.json";

/** A ready-made app that a block can stand for, see catalog/README.md. */
export type App = {
  id: string;
  name: string;
  /** The file of its logo, and how much of its plate that takes, so that all look one size. */
  logo: string;
  fit: number;
};
const known = new Map<string, App>(apps.map((app) => [app.id, app]));
const files = import.meta.glob<string>("../../../../../catalog/logos/*", {
  eager: true,
  query: "?url",
  import: "default",
});

/** Also one that is no longer offered. None for an app that only a newer version knows. */
export const appOf = (id: string | null | undefined) => (id ? known.get(id) : undefined);
export const logoOf = (app: App) => files[`../../../../../catalog/logos/${app.logo}`];
