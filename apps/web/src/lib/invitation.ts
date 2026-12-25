/**
 * An invitation link is `https://…/join#INSTANCE.SECRET`. A browser keeps what follows
 * `#` to itself, so the secret reaches no server, proxy, log or link preview by being
 * opened. The instance is there too, so that a page on another one can say so without
 * sending the secret anywhere.
 *
 * The secret is only in the memory of this page. It is taken out of the address at once,
 * and never goes into storage, the title or a query key. A reload therefore asks for the
 * link again, which whoever got it still has.
 */
export type Invitation = {
  instance: string;
  secret: string;
  /**
   * Where the link leads, without anything after it. Whoever wrote the link chose it, so the
   * secret goes there only once the instance there says that it is the one above.
   */
  address: string | undefined;
  /** Tells one that was opened later from this one, without naming the secret. */
  id: number;
};
let count = 0;

/**
 * The pages that a link with a secret leads to: an invitation, a new password, and the first
 * account of an instance. What is said above about an invitation goes for all of them.
 */
export const secretPages = ["/join", "/reset", "/setup"] as const;
export type SecretPage = (typeof secretPages)[number];

/**
 * The link to this page in an address or in a message that someone pasted. The code has a fixed
 * length, so whatever follows is left out: a full stop, a bracket, or the name under a
 * message, when the line break between them got lost on the way.
 */
export function readSecret(page: SecretPage, text: string): Invitation | undefined {
  const shape = new RegExp(
    `(https?://[^\\s/?#]+)?${page}#([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\\.([0-9a-f]{32})`,
    "i",
  );
  const [, address, instance, secret] = shape.exec(text) ?? [];
  if (!instance || !secret) return undefined;
  return {
    ...{
      instance: instance.toLowerCase(),
      secret: secret.toLowerCase(),
      id: ++count,
    },
    address: originOf(address),
  };
}

/**
 * The link in what someone pasted, whichever of them it is. Without `link` part of it is missing,
 * and without `page` nobody can tell what it was. An address has nothing after a `#`, so whatever
 * has goes nowhere, because it may be a secret.
 */
export function readPasted(text: string): { page?: SecretPage; link?: Invitation } | undefined {
  for (const page of secretPages) {
    const link = readSecret(page, text);
    if (link) return link.address ? { page, link } : { page };
  }
  if (readPlace(text)) return undefined;
  const page = secretPages.find((page) =>
    new RegExp(`(^|[\\s/])${page.slice(1)}(#|/?\\s*$)`, "i").test(text),
  );
  if (page) return { page };
  return /#|[0-9a-f]{32}/i.test(text) ? {} : undefined;
}

/** A link to a workspace, as someone copies it from a browser. */
export function readPlace(text: string) {
  const url = URL.parse(text.trim());
  const [, instance] =
    /^\/instances\/([0-9a-f-]{36})\/workspaces\//.exec(url?.pathname ?? "") ?? [];
  return url && instance
    ? { instance, address: url.origin, path: url.pathname + url.search }
    : undefined;
}

/** Leaves out a name before an @, which can look like the address. */
function originOf(address = "") {
  try {
    return new URL(address).origin;
  } catch {
    return undefined;
  }
}

export const linkTo = (address: string, instance: string, secret: string) =>
  `${address}#${instance}.${secret}`;

/** 128 random bits. Unlike `crypto.subtle` this also works without HTTPS. */
export const drawSecret = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
