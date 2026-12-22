export const day = (at: string) =>
  new Date(at).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
export const time = (at: string) => new Date(at).toLocaleTimeString([], { timeStyle: "short" });
