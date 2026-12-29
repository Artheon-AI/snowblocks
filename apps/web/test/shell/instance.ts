export const address = "http://127.0.0.1:4123";
export const instance_id = "156c4f4a-53d7-4601-8702-c82cee7818ba";

export const alex = {
  account_id: "fbcc382d-6a48-437e-83c0-f320faf88b44",
  username: "alex",
  name: "alex",
};
export const north = {
  workspace_id: "4bd46cf4-2d3c-4a8f-9c0b-3d3f0f6d7a11",
  membership_id: "0c7f7d0e-6f0f-4f43-8a52-5f0a7cbb1f02",
  name: "North",
  time_zone: "UTC",
  currency: "EUR",
  role: "owner",
};
export const south = {
  workspace_id: "31108e43-d4aa-4ba6-ab61-9c76638ac3f9",
  membership_id: "e2b7d0a4-53d7-4601-8702-c82cee7818ba",
  name: "South",
  time_zone: "UTC",
  currency: "EUR",
  role: "editor",
};
export const sales = {
  block_id: "9f1b7c52-6a0e-4a67-8f0d-6f3f3d1c2b03",
  version: 1,
  name: "Sales",
  destination: "https://sales.example/",
  paint: "blue",
  glyph: null,
  personal: false,
};

export function reply(body: unknown, status = 200) {
  const text = status === 204 ? null : JSON.stringify(body);
  return new Response(text, { status, headers: { "content-type": "application/json" } });
}

/** An instance that answers the app as a test sets it. It has two workspaces, North and South. */
export class Instance {
  signedIn = true;
  /** Whose browser it is. */
  person = alex;
  /** Whether the instance never had a workspace, as far as it said. */
  fresh = false;
  role = "owner";
  email = "alex@example.test";
  blocks: object[] = [];
  members: object[] = [
    { membership_id: north.membership_id, username: "alex", name: "alex", role: "owner" },
  ];
  /** What the instance says to someone who logs out, if it answers. */
  revoke: (() => Promise<Response>) | undefined;
  /** What the instance answers to another name for the workspace. */
  renamed: () => Promise<Response> = () => Promise.reject(new TypeError("Failed to fetch"));
  /** The name in the list of workspaces, and what holds up the list of blocks. */
  directoryName = "North";
  listing: Promise<unknown> | undefined;
  invitations: { [key: string]: unknown }[] = [];
  agents: { [key: string]: unknown }[] = [];
  joinAddress = "https://north.example.test/join";
  asked: string[] = [];
  /** Holds every answer back until it settles. */
  slow: Promise<void> | undefined;
  /** Workspaces that the instance no longer opens. */
  ended: string[] = [];
  /** Whether the instance cannot say now which workspaces someone has. */
  down = false;
  /** Whether they have no workspace any more. */
  gone = false;
  /** The answers to these get lost, after the instance did what they ask. */
  lost: string[] = [];
  /** Answers to those who wait for changes. Without one they go on waiting. */
  news: (Promise<Response> | Response)[] = [];

  readonly fetch: typeof fetch = async (input) => {
    const request = new Request(input);
    const { pathname: path } = new URL(request.url);
    this.asked.push(path);
    // Changes that nobody made are not worth waiting for.
    if (!path.endsWith("/blocks/changes")) await this.slow;
    if (this.lost.some((end) => path.endsWith(end))) throw new TypeError("Failed to fetch");
    if (path === "/api/health") return reply({ status: "ok" });
    if (path === "/api/readiness")
      return reply({
        status: this.signedIn ? (this.fresh ? "resume_setup" : "signed_in") : "claimed",
        instance_id,
        ...(this.signedIn && this.person),
      });
    if (path === "/api/sessions")
      return reply([{ id: "here", device: "Chrome", current: true, created_at: null }]);
    if (path === "/api/agents") return reply(this.agents);
    if (path === "/api/account") return reply({ ...this.person, email: this.email, events: [] });
    if (path === "/api/account/name") {
      const { from, name } = (await request.json()) as { from: string; name: string };
      if (from !== this.person.name) return reply({ error: "name_changed" }, 409);
      if (!name) return reply({ error: "invalid_name" }, 422);
      this.person = { ...this.person, name };
      return reply(null, 204);
    }
    if (path === "/api/account/email") {
      const body = (await request.json()) as { from: string; email: string };
      if (body.from !== this.email) return reply({ error: "access_changed" }, 409);
      this.email = body.email;
      return reply(null, 204);
    }
    if (path === "/api/sign-in") {
      this.signedIn = true;
      return reply(null, 204);
    }
    if (path === "/api/sessions/revoke") {
      if (this.revoke) return this.revoke();
      this.signedIn = false;
      return reply(null, 204);
    }
    // Nothing changes while anyone waits for news.
    if (path.endsWith("/blocks/changes")) return this.news.shift() ?? new Promise(() => {});
    const mine = { ...north, role: this.role, name: this.directoryName };
    if (path === "/api/workspaces" && this.down) return reply({ error: "unavailable" }, 503);
    if (path === "/api/workspaces")
      return reply({
        person: this.person,
        can_create: this.fresh,
        workspaces: this.gone ? [] : [mine, south],
      });
    for (const workspace of [mine, south]) {
      const at = `/api/workspaces/${workspace.workspace_id}`;
      if (path === `${at}/open` && !this.ended.includes(workspace.name)) return reply(workspace);
      if (path === `${at}/blocks`) {
        const list = {
          ...{ position: 1, mark: "first", restored: false, blocks: this.blocks },
          layout: { version: 0, entries: [], off: [], changed: {} },
          workspace: { name: workspace.name, version: 0 },
        };
        await this.listing;
        return reply(list);
      }
      if (path === `${at}/rename`) return this.renamed();
      if (path === `${at}/crm/settings`)
        return reply({ creates_companies: true, won_makes_customer: true });
      if (path === `${at}/members`)
        return reply(this.members.map((member) => ({ assignable_roles: [], ...member })));
      if (path === `${at}/invitations`)
        return reply({
          ...{ join_address: this.joinAddress, roles: ["admin", "editor", "viewer"], replaced: [] },
          invitations: this.invitations,
        });
      if (path === `${at}/invitations/create`) {
        const made = {
          ...{ invitation_id: crypto.randomUUID(), role: "editor", invited_by: this.person },
          ...{ created_at: "2026-01-01T10:00:00Z", expires_at: "2026-01-08T10:00:00Z" },
          ...{ state: "pending", accepted_by: null, manageable: true },
        };
        this.invitations = [made, ...this.invitations];
        return reply(made);
      }
    }
    return reply({ error: "forbidden" }, 403);
  };

  /** Hold every answer back from here on. The function it returns lets them go. */
  hold() {
    let release = () => {};
    this.slow = new Promise((resolve) => (release = resolve));
    return () => {
      this.slow = undefined;
      release();
    };
  }
}
