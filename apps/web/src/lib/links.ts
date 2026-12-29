/** A website as people write it, without what every address begins with. */
export const bareAddress = (text: string) =>
  text.replace(/^https?:\/\/(www\.)?/i, "").replace(/\/$/, "");

/** Opens a new message to this address. A name can have a sign in it that a link has a use for. */
export const mailTo = (address: string) =>
  `mailto:${encodeURIComponent(address).replaceAll("%40", "@").replaceAll("%2B", "+")}`;

/** Calls this number. In "+44 (0)20" the 0 is for whoever calls inside of the country. */
export function callTo(number: string) {
  const isAbroad = /^\s*(\+|00)/.test(number);
  return `tel:${(isAbroad ? number.replace(/\(\s*0\s*\)/, "") : number).replace(/[^\d+]/g, "")}`;
}
