import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

import { webkit, type Browser } from "playwright";

import { checkAccountCommands } from "./account-commands.mts";
import { browserAdministrators } from "./administrators-browser.mts";
import { browserBlockEdits, browserBlockRecovery, checkBlockEdits } from "./block-edits.mts";
import { browserBlocks, checkBlocks } from "./blocks.mts";
import { browserDrops } from "./files-dropped.mts";
import { browserFiles } from "./files-on-records.mts";
import { browserSafeFiles } from "./files-safe.mts";
import { browserFind } from "./find.mts";
import { browserFollowUps } from "./follow-ups.mts";
import {
  browserInvitations,
  browserJoining,
  checkInterruptedInvitations,
  checkInvitations,
  checkLivePeople,
} from "./invitations.mts";
import { checkAddresses } from "./addresses.mts";
import { browserAdding } from "./adding.mts";
import { checkAppSignIn } from "./app-sign-in.mts";
import { checkAgentCommands } from "./agent-commands.mts";
import { checkAgentTools } from "./agent-tools.mts";
import { browserAgents } from "./agents.mts";
import { browserArrange } from "./arrange.mts";
import { browserContacts } from "./contacts.mts";
import { browserConverge } from "./converge.mts";
import { browserMoves } from "./converge/board.mts";
import { checkBrowserApproval, checkClientAuthorization } from "./approval.mts";
import { recovery } from "./changed-database.mts";
import { claimThroughApi, claimThroughBrowser } from "./claiming.mts";
import { checkBrowserCookies } from "./cookies.mts";
import { checkIndependentBusiness, checkMemberships, setupBusinesses } from "./memberships.mts";
import { browserSessions } from "./sessions.mts";
import { checkGuards, checkRecovery } from "./sign-in.mts";
import { browserWorkspaces } from "./workspaces.mts";
import { checkApart } from "./apart.mts";
import { checkLayout } from "./layout.mts";
import { checkLevels } from "./levels.mts";
import { browserLogos } from "./logos.mts";
import { checkAddressCommands } from "./address-commands.mts";
import { checkLogin } from "./login.mts";
import { browserLive, checkLive } from "./live.mts";
import { browserAllNotes } from "./all-notes.mts";
import { browserNotesTogether } from "./notes-together.mts";
import { browserNotes } from "./notes.mts";
import { browserWaitingNotes, browserWaitingNotesInWebKit } from "./waiting-notes.mts";
import { browserPdf } from "./pdf.mts";
import { browserPending } from "./pending.mts";
import { browserReconnect, browserRestarts, browserRestore, checkHistories } from "./recovery.mts";
import {
  browserDeparture,
  browserTransfer,
  checkInterruptedOwnership,
  checkLiveEndings,
  checkOwnership,
} from "./ownership.mts";
import { browserHelper, browserPasswords, browserReset } from "./passwords-browser.mts";
import { browserPersonal, checkPersonalBlocks } from "./personal.mts";
import { checkAttempts, checkFlood, checkTidying } from "./password-limits.mts";
import { checkInterruptedPasswords, checkPasswords, checkRestoredPasswords } from "./passwords.mts";
import { checkRename } from "./rename.mts";
import { browserLargeChange } from "./large-change.mts";
import { browserRun } from "./run.mts";
import { browserReopen, browserReopenRestored, browserStores } from "./reopen.mts";
import { browserNames } from "./names.mts";
import { browserNewDay } from "./new-day.mts";
import { browserNextStep } from "./next-step.mts";
import { browserTeamFields } from "./team-fields.mts";
import { checkPictures } from "./picture-commands.mts";
import { checkFileCommands } from "./file-commands.mts";
import { browserWorkspaceName, checkWorkspaceName } from "./workspace-name.mts";
import { browserYourAgents } from "./your-agents.mts";
import { browserFounder, browserTeammate } from "./start.mts";
import { checkSeed } from "./seed.mts";
import { checkBlockCommands } from "./block-commands.mts";
import { browserDomain } from "./domain.mts";
import { checkInstanceCommands } from "./instance-commands.mts";
import { browserShare } from "./share.mts";
import { checkSnowblocks } from "./snowblocks.mts";
import { checkTeamCommands } from "./team-commands.mts";
import { browserTeam, checkTeam } from "./team.mts";
import { browserTerminals, checkTerminals } from "./terminals.mts";
import { browserUpdating } from "./being-updated.mts";
import { checkVersionCommands } from "./version-commands.mts";
import { checkCommandsWithoutDatabase } from "./waiting-commands.mts";
import { checkLateDatabase, frozen, stopsWhileStarting } from "./waiting.mts";
import { launch, launchChromium, servers, stop, stopPreviews } from "./support.mts";
import { Postgres } from "../../../scripts/postgres.ts";
import { takeTurn } from "../../../scripts/queue.ts";

/** Starts the browser of this journey the first time it asks for it. */
type Open = () => Promise<Browser>;
type Journey = (a: Postgres, open: Open) => Promise<void>;
/** Most journeys take one PostgreSQL server. `just check` counts on what is said here. */
type WithTwo = { two: (a: Postgres, b: Postgres, open: Open) => Promise<void> };
const withTwo = (two: WithTwo["two"]): WithTwo => ({ two });

// Each journey has its own process and an empty, running `a`. The slowest come first.

/** In Chromium. */
const inBrowser: Record<string, Journey | WithTwo> = {
  "converge-browser": withTwo(async (a, b, open) => {
    b.start();
    await browserConverge([a, b], await open());
  }),
  "apart-browser": withTwo(async (a, b, open) => checkApart(a, b, await open())),
  "converge-board": async (a, open) => browserMoves(a, await open()),
  "restarts-browser": async (a, open) => browserRestarts(a, await open()),
  recovery: withTwo(async (a, b, open) => recovery(a, b, await open())),
  "pending-browser": async (a, open) => browserPending(a, await open()),
  "reopen-browser": async (a, open) => browserReopen(a, await open()),
  "arrange-browser": async (a, open) => browserArrange(a, await open()),
  "workspace-name-browser": async (a, open) => browserWorkspaceName(a, await open()),
  "restore-browser": async (a, open) => browserRestore(a, await open()),
  "live-browser": async (a, open) => browserLive(a, await open()),
  "reopen-restored": async (a, open) => browserReopenRestored(a, await open()),
  "contacts-browser": async (a, open) => browserContacts(a, await open()),
  "large-change-browser": async (a, open) => browserLargeChange(a, await open()),
  "run-browser": async (a, open) => browserRun(a, await open()),
  "names-browser": async (a, open) => browserNames(a, await open()),
  "new-day-browser": async (a, open) => browserNewDay(a, await open()),
  "next-step-browser": async (a, open) => browserNextStep(a, await open()),
  "team-fields-browser": async (a, open) => browserTeamFields(a, await open()),
  "follow-ups-browser": async (a, open) => browserFollowUps(a, await open()),
  "departure-browser": async (a, open) => browserDeparture(a, await open()),
  "sign-in-browser": async (a, open) => {
    const browser = await open();
    await checkBrowserApproval(a, browser);
    a.reset();
    await claimThroughBrowser(a, browser);
    a.reset();
    await browserSessions(a, browser);
  },
  "find-browser": async (a, open) => browserFind(a, await open()),
  "domain-browser": async (a, open) => browserDomain(a, await open()),
  "teammate-browser": async (a, open) => browserTeammate(a, await open()),
  "reconnect-browser": async (a, open) => browserReconnect(a, await open()),
  "adding-browser": async (a, open) => browserAdding(a, await open()),
  "passwords-browser": async (a, open) => browserPasswords(a, await open()),
  "workspaces-browser": async (a, open) => browserWorkspaces(a, await open()),
  "founder-browser": async (a, open) => browserFounder(a, await open()),
  "block-recovery-browser": async (a, open) => browserBlockRecovery(a, await open()),
  "blocks-browser": async (a, open) => browserBlocks(a, await open()),
  "share-browser": async (a, open) => browserShare(a, await open()),
  "updating-browser": async (a, open) => browserUpdating(a, await open()),
  "administrators-browser": async (a, open) => browserAdministrators(a, await open()),
  "stores-browser": async (a, open) => browserStores(a, await open()),
  "team-browser": async (a, open) => browserTeam(a, await open()),
  "invitations-browser": async (a, open) => browserInvitations(a, await open()),
  "transfer-browser": async (a, open) => browserTransfer(a, await open()),
  "reset-browser": async (a, open) => browserReset(a, await open()),
  "block-edits-browser": async (a, open) => browserBlockEdits(a, await open()),
  "joining-browser": async (a, open) => browserJoining(a, await open()),
  "personal-browser": async (a, open) => browserPersonal(a, await open()),
  "agents-browser": async (a, open) => browserAgents(a, await open()),
  // In all three browsers, because each draws letters in its own way.
  "pdf-browser": async (a, open) => browserPdf(a, await open()),
  // In WebKit too, also as on a phone, because each has its own way to change a text.
  "notes-browser": async (a, open) => browserNotes(a, await open()),
  "notes-together-browser": async (a, open) => browserNotesTogether(a, await open()),
  "all-notes-browser": async (a, open) => browserAllNotes(a, await open()),
  // Each starts browsers of its own, because a profile has to be closed and opened again.
  "waiting-notes-browser": (a) => browserWaitingNotes(a),
  "files-browser": async (a, open) => browserFiles(a, await open()),
  "files-dropped-browser": async (a, open) => browserDrops(a, await open()),
  // In all three browsers, because each has its own ways to run something.
  "files-safe-browser": async (a, open) => browserSafeFiles(a, await open()),
  "logos-browser": async (a, open) => browserLogos(a, await open()),
  cookies: async (a, open) => checkBrowserCookies(a, await open()),
  "helper-browser": async (a, open) => browserHelper(a, await open()),
  "your-agents-browser": async (a, open) => browserYourAgents(a, await open()),
  rename: async (a, open) => checkRename(a, await open()),
  "terminals-browser": async (a, open) => browserTerminals(a, await open()),
};
/** In WebKit, those about coming back, where each browser has its own ways to sleep and to store. */
const inWebKit: Record<string, Journey | WithTwo> = {
  "restore-webkit": async (a, open) => browserRestore(a, await open()),
  "reopen-webkit": async (a, open) => browserReopen(a, await open()),
  "reconnect-webkit": async (a, open) => browserReconnect(a, await open()),
  "waiting-notes-webkit": (a) => browserWaitingNotesInWebKit(a),
  "cookies-webkit": async (a, open) => checkBrowserCookies(a, await open()),
};
/** With the command line, or with the API alone. */
const withoutBrowser: Record<string, Journey | WithTwo> = {
  "block-commands": (a) => checkBlockCommands(a),
  "address-commands": (a) => checkAddressCommands(a),
  ownership: (a) => checkOwnership(a),
  "live-people": (a) => checkLivePeople(a),
  "live-endings": (a) => checkLiveEndings(a),
  "password-flood": (a) => checkFlood(a),
  live: (a) => checkLive(a),
  login: (a) => checkLogin(a),
  "account-commands": (a) => checkAccountCommands(a),
  levels: (a) => checkLevels(a),
  invitations: (a) => checkInvitations(a),
  blocks: (a) => checkBlocks(a),
  "instance-commands": withTwo((a, b) => checkInstanceCommands(a, b)),
  memberships: withTwo(async (a, b) => {
    b.start();
    const businesses = await setupBusinesses(a);
    a.sql(readFileSync("apps/server/tests/fixtures/team.sql", "utf8"));
    const other = await launch(b);
    await checkIndependentBusiness(b, other.url, businesses);
    await other.stop();
    await checkMemberships(a, businesses);
    await businesses.server.stop();
  }),
  "version-commands": (a) => checkVersionCommands(a),
  "ownership-interrupted": (a) => checkInterruptedOwnership(a),
  addresses: (a) => checkAddresses(a),
  histories: withTwo((a, b) => checkHistories(a, b)),
  "block-edits": (a) => checkBlockEdits(a),
  "team-commands": (a) => checkTeamCommands(a),
  "agent-commands": (a) => checkAgentCommands(a),
  seed: withTwo((a, b) => checkSeed(a, b)),
  "sign-in": withTwo(async (a, b) => {
    b.start();
    const other = await launch(b);
    await claimThroughApi(a, other.url);
    await checkRecovery(a, b, other.url);
    a.reset();
    await checkClientAuthorization(a, other.url);
    a.reset();
    await checkGuards(a);
    await other.stop();
  }),
  "late-database": (a) => checkLateDatabase(a),
  layout: (a) => checkLayout(a),
  terminals: (a) => checkTerminals(a),
  "invitations-interrupted": (a) => checkInterruptedInvitations(a),
  "picture-commands": (a) => checkPictures(a),
  "file-commands": (a) => checkFileCommands(a),
  "passwords-interrupted": (a) => checkInterruptedPasswords(a),
  snowblocks: (a) => checkSnowblocks(a),
  "agent-tools": (a) => checkAgentTools(a),
  "app-sign-in": (a) => checkAppSignIn(a),
  passwords: (a) => checkPasswords(a),
  "password-attempts": (a) => checkAttempts(a),
  "waiting-commands": (a) => checkCommandsWithoutDatabase(a),
  team: (a) => checkTeam(a),
  "passwords-restored": (a) => checkRestoredPasswords(a),
  "personal-blocks": (a) => checkPersonalBlocks(a),
  "workspace-name": (a) => checkWorkspaceName(a),
  "password-tidying": (a) => checkTidying(a),
  "stops-while-starting": (a) => stopsWhileStarting(a),
};
const journeys = { ...inBrowser, ...inWebKit, ...withoutBrowser };

const signals = ["SIGINT", "SIGTERM", "SIGHUP"] as const;

async function runJourney(name: string, journey: Journey | WithTwo) {
  const two = typeof journey !== "function";
  await takeTurn("one instance journey", two ? 2 : 1);
  const databases: Postgres[] = [];
  function cleanupDatabases() {
    for (const db of databases) {
      db.close();
      assert(!existsSync(db.socket));
    }
  }
  // PostgreSQL runs outside the foreground process group. One Ctrl-C reaches
  // this process from the terminal and again from the runner, so keep listening:
  // without a listener the second one would end the cleanup halfway.
  for (const signal of signals)
    process.on(signal, () => {
      if (frozen !== undefined) process.kill(frozen, "SIGCONT");
      for (const child of servers) child.kill();
      cleanupDatabases();
      process.exit(1);
    });
  const a = Postgres.disposable();
  const b = Postgres.disposable();
  const local = Postgres.local();
  databases.push(a, b, local);
  console.log(`Databases in ${databases.map((db) => db.socket).join(" ")}`);
  let browser: Browser | undefined;
  try {
    assert.throws(() => local.reset(), /persistent/);
    a.start();
    const open = async () =>
      (browser ??= await (name in inWebKit ? webkit.launch() : launchChromium()));
    await (two ? journey.two(a, b, open) : journey(a, open));
  } finally {
    await Promise.all([...servers].map(stop));
    await browser?.close();
    await stopPreviews();
    cleanupDatabases();
  }
}

if (process.argv.includes("--list")) {
  // For scripts/test-all.ts, which runs several at a time.
  const list = Object.entries(journeys).map(([name, journey]) => ({
    name,
    browser: !(name in withoutBrowser),
    servers: typeof journey === "function" ? 1 : 2,
  }));
  console.log(JSON.stringify(list));
} else {
  const only = process.argv.find((argument) => argument.startsWith("--only="));
  const name = only?.slice("--only=".length) ?? "";
  if (Object.hasOwn(journeys, name)) await runJourney(name, journeys[name]!);
  else {
    const names = Object.keys(journeys).toSorted().join(", ");
    console.error(`There is no journey ${name}. The journeys: ${names}`);
    process.exitCode = 1;
  }
}
