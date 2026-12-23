export const cookieHelp =
  "Allow secure cookies and use HTTPS or a browser that supports secure cookies on loopback.";

// A short-lived, non-secret probe avoids spending a setup code on browsers
// that reject Secure cookies here. Only readiness can confirm a real session.
export function acceptsSecureCookies() {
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
