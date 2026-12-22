// What happens at one instance to someone who has another one on screen.
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

import { edit } from "./block-edits.mts";
import { add, added, crm, type Place } from "./blocks.mts";
import { gate, type Host, type Tools } from "./connections.mts";
import { expectedRail, look, readAll } from "./converge.mts";
import { deviceOf } from "./device.mts";
import { invitee, inviter } from "./invitations.mts";
import { holder } from "./ownership.mts";
import { capture, captureAll } from "./station.mts";
import { expect, signIn } from "./team.mts";
import type { Postgres } from "../../../scripts/postgres.ts";

type Member = Parameters<Place["remove"]>[0];

/**
 * Alex works at two instances in one app. While the second is on screen, Dev, who owns
 * North at the first one by now, removes Alex there and invites them again. An edit is on
 * its way all the while, or its answer is, or an earlier look at the memberships.
 */
export async function checkElsewhere<Run extends Host>(databases: Postgres[], tools: Tools<Run>) {
  const [one, two] = await Promise.all(databases.map(tools.instance));
  assert(one && two);
  const [gateOne, gateTwo] = await Promise.all([gate(one.running.url), gate(two.running.url)]);
  const host = tools.start();
  /** Nothing in the page may fail without the page knowing. */
  const crashes: string[] = [];
  const context = await tools.browser.newContext({
    ...{ viewport: { width: 1200, height: 768 }, reducedMotion: "reduce" },
  });
  try {
    const before = await one.enter("North");
    const { workspace_id } = before.context;
    const { block } = await added(await add(before, crm));
    await added(await add(before, { ...crm, name: "Docs" }));
    await added(await add(await two.enter("North"), { ...crm, name: "Beside" }));
    const people = JSON.parse(await expect(await before.list(), 200)) as Member[];
    await expect(await holder(before).transfer(people.find((m) => m.username === "dev")!), 204);
    const dev = await (await signIn(one.running.url, one.instance_id, "dev")).enter("North");
    const remove = async () => {
      const members = JSON.parse(await expect(await dev.list(), 200)) as Member[];
      await expect(await dev.remove(members.find((m) => m.username === "alex")!), 204);
    };
    const invite = async () => {
      const { secret } = await inviter(dev).link("admin");
      const { accept } = invitee(one.running.url, one.instance_id);
      await expect(await accept(secret, one), 200);
    };
    const saved = async () =>
      (await readAll(dev)).blocks.find((b) => b.block_id === block.block_id)!;
    const rename = async (name: string) => added(await edit(dev, await saved(), { name }));

    await tools.connect(host, tools.browser, gateTwo.url);
    await host.call("select", {
      connection: await tools.connect(host, tools.browser, gateOne.url),
    });
    const page = await tools.openApp(context, one.origin, () => host);
    page.on("pageerror", (error) => crashes.push(error.stack ?? error.message));
    const device = await deviceOf(context, one.origin);
    const button = (name: string | RegExp) => page.getByRole("button", { name });
    const row = (name: string | RegExp) => page.getByRole("menuitem", { name });
    const at = (place: typeof gateOne, name = "North") =>
      button(new RegExp(`^${name} at ${place.host}, Switch workspace`));
    /** What every way to forget the unfinished edit says first. */
    const losing = "1 change may not be saved. This device forgets it if you go on.";
    const notices = page.locator("[data-notices] section");
    const heading = (name: string) => page.getByRole("heading", { name, exact: true }).waitFor();
    const kept = async () => (await device.found()).some(({ key }) => key[2] === workspace_id);
    async function until(what: string, so: () => Promise<boolean>) {
      for (let i = 0; !(await so()); i++) {
        assert(i < 80, what);
        await delay(50);
      }
    }
    const go = async (to: typeof gateOne, name = "North") => {
      await button(/Switch workspace$/).press("Enter");
      await row(new RegExp(`^${name}.*${to.host}`)).press("Enter");
      await button(new RegExp(`^${name}.*Switch workspace`)).waitFor();
      await button(new RegExp(name === "North" ? `^North at ${to.host}` : `^${name}`)).waitFor();
    };
    /** Type another name and leave the form while the request or its answer is held. */
    async function send(name: string, part: "request" | "answer", path = "/blocks/edit") {
      await page.locator(`nav [data-drag="${block.block_id}"]`).press("Enter");
      await button("Edit").press("Enter");
      const field = page.getByLabel("Name", { exact: true });
      await field.fill(name);
      const held = gateOne.hold(path, part, path !== "/blocks/edit");
      await field.press("Enter");
      await held.arrival;
      await page.keyboard.press("Escape");
      await page.getByRole("dialog").waitFor({ state: "hidden" });
      return held;
    }
    /** What this page shows is what somebody who opens it afresh would see. */
    async function same() {
      const place = await (await signIn(one!.running.url, one!.instance_id, "alex")).enter("North");
      const fresh = await readAll(place);
      let rail;
      await until("The page is not what is saved", async () => {
        rail = (await page.evaluate(look)).rail;
        return JSON.stringify(rail) === JSON.stringify(expectedRail(fresh));
      });
    }

    /** Back as a new member: at Home, with one tab and nothing visited. Then to the block. */
    async function afresh(name: string) {
      await heading("Welcome back, alex");
      assert.deepEqual((await page.evaluate(look)).tabs, ["Home"], "The old tabs came back");
      const recent = page.getByRole("region", { name: "Recently visited" });
      assert.equal(await recent.getByRole("listitem").count(), 0, "The old places came back");
      assert.equal(await page.evaluate(() => document.documentElement.dataset["theme"]), undefined);
      await page.locator(`nav [data-drag="${block.block_id}"]`).press("Enter");
      await heading(name);
    }

    // Each workspace has a theme of its own on this device. The way there shows it already,
    // and what belongs to no workspace follows the system, which is light.
    await at(gateOne).waitFor();
    const dark = async () => {
      await button("alex, account menu").press("Enter");
      await row("Dark theme").press("Enter");
      await page.waitForFunction(() => document.documentElement.dataset["theme"] === "dark");
    };
    await dark();
    /** Every frame while something happens: how it looked, and what there was to see. */
    async function frames(during: () => Promise<unknown>) {
      await page.evaluate(() => {
        const seen: string[] = [];
        const note = () => {
          const color = getComputedStyle(document.body).backgroundColor;
          const [light = 0] = color.match(/[\d.]+/g)!.map(Number);
          const bright = color.startsWith("rgb") ? light > 127 : light > 0.5;
          const place = document.querySelector('[aria-label$="Switch workspace"]');
          seen.push(`${bright ? "light" : "dark"} ${place ? "workspace" : "between"}`);
          if (seen.length < 2000) requestAnimationFrame(note);
        };
        note();
        Object.assign(globalThis, { seen: () => seen });
      });
      await during();
      await delay(100);
      const all = await page.evaluate(() =>
        (globalThis as unknown as { seen: () => string[] }).seen(),
      );
      return all.filter((one, i) => one !== all[i - 1]);
    }
    const [light, dim] = ["light workspace", "dark workspace"];
    assert.deepEqual(await frames(() => go(gateTwo)), [dim, "light between", light]);
    assert.deepEqual(await frames(() => go(gateOne)), [light, "dark between", dim]);
    await go(gateTwo);
    await dark();
    assert.deepEqual(await frames(() => go(gateOne)), [dim, "dark between", dim]);
    await button(/Switch workspace$/).press("Enter");
    await row("Connections").press("Enter");
    await heading("Connections");
    assert.equal(await page.evaluate(() => document.documentElement.dataset["theme"]), undefined);
    await button("Back").press("Enter");
    await at(gateOne).waitFor();

    // Their own rail, and an edit that the instance has not seen when their access ends.
    await at(gateOne).waitFor();
    await page.locator(`nav [data-drag="${block.block_id}"]`).press("Shift+F10");
    for (const item of ["Move to", "Move to the bottom"]) {
      await delay(100);
      await row(item).last().press("Enter");
    }
    await until("The rail was not saved", async () => {
      const { layout } = await readAll(await one.enter("North"));
      return layout.version > 0;
    });
    await until("The workspace was not kept", kept);
    const unsent = await send("Never saved", "request");
    await go(gateTwo);
    await button("Beside, opens crm.example outside Snowblocks").waitFor();
    // Where it is stands beside the name only while two workspaces share that name.
    const shown = async () =>
      (await page.getByRole("main").innerText()).replace(`${gateTwo.host}\n`, "");
    const beside = await shown();
    await button(/Switch workspace$/).press("Enter");
    await row(/North.*1 change may not be saved/).waitFor();
    await page.keyboard.press("Escape");
    await remove();
    const heard = gateOne.said.length;
    unsent.release();
    await rename("Confidential");
    // The refusal is about another instance than the one on screen.
    await until("The refusal never came", async () =>
      gateOne.said.slice(heard).some(({ url }) => url.endsWith("/blocks/edit")),
    );
    await delay(200);
    assert.equal(await shown(), beside, "The other instance changed");
    assert.equal(await page.getByRole("alert").count(), 0);
    await button(/Switch workspace$/).press("Enter");
    await until("The switcher still offers it", async () => (await row(/^North/).count()) === 1);
    assert.equal(await row(/may not be saved/).count(), 0, "Their work outlived their access");
    await capture(page, "elsewhere-removed");
    await row("Connections").press("Enter");
    await heading("Connections");
    assert.equal(
      await page.getByText(/may not be saved/).count(),
      0,
      "Their work is still counted",
    );
    await button("Back").press("Enter");
    await button("Beside, opens crm.example outside Snowblocks").waitFor();
    await until("The copy of the workspace stayed", async () => !(await kept()));
    const told = gateOne.said.slice(heard).map(({ text }) => text);
    assert(!told.some((text) => text.includes("Confidential")), "They were told after that");
    assert.equal((await saved()).name, "Confidential");

    // Invited again, they are a new member. Nothing from before comes back.
    await invite();
    await go(gateOne);
    await afresh("Confidential");
    await same();
    assert.equal(await notices.count(), 0);
    assert(!(await page.content()).includes("Never saved"));

    // This edit is saved, but its answer is about a membership that ended meanwhile.
    const answered = await send("Saved before", "answer");
    await go(gateTwo);
    await remove();
    await rename("Newer");
    await invite();
    await go(gateOne);
    answered.release();
    await afresh("Newer");
    await delay(300);
    await same();
    assert.equal(await notices.count(), 0);

    // The app asks which workspaces they have, and the answer is from before the invitation.
    // By the time it arrives they are there, with an edit of their own on its way.
    await go(gateTwo);
    await remove();
    const late = gateOne.hold("/api/workspaces", "answer");
    await button(/Switch workspace$/).press("Enter");
    await late.arrival;
    await page.keyboard.press("Escape");
    await invite();
    await go(gateOne);
    await afresh("Newer");
    await until("The workspace was not kept again", kept);
    const own = await send("Mine", "request");
    const news = gateOne.said.length;
    late.release();
    await until("The late answer never came", async () =>
      gateOne.said.slice(news).some(({ url }) => url === "/api/workspaces"),
    );
    await delay(300);
    assert(await kept(), "An old answer removed the copy of a workspace they are in");
    await heading("Mine");
    await go(gateTwo);
    await button(/Switch workspace$/).press("Enter");
    await row(/North.*1 change may not be saved/).waitFor();
    await page.keyboard.press("Escape");
    await go(gateOne);
    // Signing out would make this device forget it.
    await button("alex, account menu").press("Enter");
    await row("Manage sessions").press("Enter");
    await page.getByText(losing).waitFor();
    await captureAll(page, "elsewhere-sign-out");
    own.release();
    await page.getByText(losing).waitFor({ state: "hidden" });
    await page.keyboard.press("Escape");
    await until("The edit was not saved", async () => (await saved()).name === "Mine");
    await same();
    assert.equal(await notices.count(), 0);

    // Another installation answers for a while, under a form that someone is typing in. To
    // them it is like any outage, and what they typed stays. It is asked who it is, and is
    // told nothing.
    await page.locator(`nav [data-drag="${block.block_id}"]`).press("Enter");
    await button("Edit").press("Enter");
    const typing = page.getByLabel("Name", { exact: true });
    await typing.fill("Typed meanwhile");
    const strange = gateOne.heard.length;
    gateOne.serve(two.running.url);
    await until("It was never asked", async () => gateOne.heard.length > strange);
    await typing.press("Enter");
    await page.getByText(/Could not confirm/).waitFor({ timeout: 20_000 });
    assert.equal(await typing.inputValue(), "Typed meanwhile");
    await capture(page, "elsewhere-form-kept");
    for (const { url, text } of gateOne.heard.slice(strange)) {
      assert.match(url, /^\/api\/(health|readiness)$/, "It was asked for more than its name");
      assert.doesNotMatch(text, /bearer|Typed/i);
    }
    gateOne.serve(one.running.url);
    await page.getByRole("dialog").getByRole("button", { name: "Try again" }).press("Enter");
    await until("The edit was not saved", async () => (await saved()).name === "Typed meanwhile");
    await page.getByRole("dialog").waitFor({ state: "hidden" });
    await same();

    // Another installation takes the address of the one on screen, with an edit on its way.
    // They hear who answers there, and what this device keeps waits for their decision.
    const replaced = page.getByRole("heading", { name: /^Another Snowblocks answers/ });
    const lost = await send("Unanswered", "request");
    const since = gateOne.heard.length;
    gateOne.serve(two.running.url);
    lost.release();
    await replaced.waitFor({ timeout: 35_000 });
    await capture(page, "elsewhere-replaced");
    for (const { url, text } of gateOne.heard.slice(since)) {
      assert.match(url, /^\/api\/(health|readiness)$/, "It was asked for more than its name");
      assert.doesNotMatch(text, /bearer/i);
    }
    assert(await kept(), "The copy went before the person decided");
    await button("Connections").press("Enter");
    await page.getByText(/1 change may not be saved/).waitFor();
    await button(`Forget ${gateOne.host}`).press("Enter");
    await page.getByRole("alertdialog").getByText(losing).waitFor();
    await captureAll(page, "elsewhere-forget");
    await page.getByRole("alertdialog").getByRole("button", { name: "Cancel" }).press("Enter");
    await page.getByRole("alertdialog").waitFor({ state: "hidden" });
    await button(`New address for ${gateOne.host}`).press("Enter");
    await page.getByText(losing).waitFor();
    await captureAll(page, "elsewhere-new-address");
    // The one it moved to may be one they use already. That ends the earlier connection too.
    await page.getByLabel("Instance address").fill(gateTwo.url);
    await page.getByLabel("Instance address").press("Enter");
    await page.getByText(/^Another Snowblocks answers at this address/).waitFor();
    await button("Back").press("Enter");
    await heading("Connections");
    await button("Back").press("Enter");
    await replaced.waitFor();
    // It was only a detour, and everything is as it was.
    gateOne.serve(one.running.url);
    await button("Retry").press("Enter");
    await button("Try again").press("Enter");
    await until("The edit was not saved", async () => (await saved()).name === "Unanswered");
    await until("It still asks about the edit", async () => (await notices.count()) === 0);
    await same();

    // The same news about an instance they have left does not change what they see now. The
    // app asks who is there before it sends their edit, and hears it after the switch.
    const asked = await send("Too late", "request", "/api/readiness");
    await delay(200);
    await go(gateTwo);
    await button("Beside, opens crm.example outside Snowblocks").waitFor();
    const now = await shown();
    const answers = gateOne.said.length;
    gateOne.serve(two.running.url, false);
    const seen = await frames(async () => {
      asked.release();
      await until("The news never came", () => Promise.resolve(gateOne.said.length > answers));
      await delay(1000);
    });
    assert(gateOne.said.slice(answers).every(({ text }) => text.includes(two.instance_id)));
    assert.deepEqual(seen, [dim], "The other instance was drawn again");
    assert.equal(await shown(), now, "The other instance changed");
    assert.equal(await replaced.count(), 0);
    assert.deepEqual(crashes, []);
  } catch (error) {
    console.error(crashes.join("\n"));
    for (const page of context.pages())
      if (page.url().startsWith("http")) {
        await capture(page, "elsewhere-failed");
        console.error(await page.locator("body").innerText());
      }
    throw error;
  } finally {
    await context.close();
    host.quit();
    for (const each of [gateOne, gateTwo]) each.close();
    await Promise.all([one, two].map(({ running }) => running.stop()));
  }
}
