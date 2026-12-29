/** What can lie over the page. Only one of them does at a time. */
export type WindowName =
  | "search"
  | "settings"
  | "menu"
  | "tabs"
  | "add"
  /** The same window in Get started. */
  | "apps"
  | "invite"
  | "edit"
  | "share"
  | "remove"
  | "folder"
  | "trash"
  | "reset"
  | "skip"
  | "finish";
