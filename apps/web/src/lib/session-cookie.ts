import { desktopPlatform } from "./desktop";

export const cookieHelp =
  "Allow cookies for this page, and open it over HTTPS or in another browser.";

// A short-lived, non-secret probe avoids spending a setup code on browsers
// that reject Secure cookies here. Only readiness can confirm a real session.
export function acceptsSecureCookies() {
  // The app keeps no cookie. Its host puts the session into the system keychain.
  if (desktopPlatform()) return true;
  const probe = "__Host-snowblocks-check=" + crypto.randomUUID();
  const flags = "; Secure; SameSite=Strict; Path=/; Max-Age=";
  try {
    document.cookie = probe + flags + "10";
    const accepted = document.cookie.split(";").some((pair) => pair.trim() === probe);
    document.cookie = probe + flags + "0";
    return accepted;
  } catch {
    return false;
  }
}

/** For someone whose password was right, and who is still not signed in. */
export const notKept = () =>
  desktopPlatform()
    ? "The app didn’t keep you signed in. Unlock the system keychain, then try again."
    : `The browser didn’t keep you signed in. ${cookieHelp}`;
