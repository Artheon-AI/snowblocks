import assert from "node:assert/strict";
import type { Browser } from "playwright";

import { visitors } from "./invitations.mts";
import { choose, crowd, focused, loseReply, type, type Visitor } from "./passwords-browser.mts";
import { fresh } from "./passwords.mts";
import { workspacePassword } from "./support.mts";
import type { Postgres } from "../../../scripts/postgres.ts";

/** Administrators make each other, help each other back in and stop, and one always stays. */
export async function browserAdministrators(database: Postgres, browser: Browser) {
  const place = await visitors(database, browser, "administrators-browser");
  const { running, forgets } = place;
  const { come, settings, enter } = await crowd(place);
  const [alex, cam] = await Promise.all([come("alex", 1200, 900), come("cam", 320, 640)]);
  const administers = ({ page }: Visitor, person: string) =>
    page.getByRole("listitem").filter({ hasText: person }).getByText("Administrator").waitFor();
  const confirm = async ({ page }: Visitor, password: string) =>
    (await type(page, "Your own password", password)).press("Enter");
  const instance = "Snowblocks instance";

  await settings(cam, instance);
  await cam.says("You have an account here");
  assert.equal(await cam.page.getByRole("heading", { name: "Accounts" }).count(), 0);

  // Whoever is alone has nothing to choose about themselves.
  await settings(alex, instance);
  await alex.button("More for alex").waitFor();
  await choose(alex, "operator", "Remove as administrator");
  await alex.says("Their account and workspaces stay.");
  await confirm(alex, workspacePassword);
  await alex.button("More for alex").waitFor({ state: "detached" });
  await focused(alex.page, "button", "More for operator");

  // A wrong password changes nothing. The right one does, although the first reply is lost.
  await choose(alex, "cam", "Make administrator");
  const making = alex.page.getByRole("alertdialog", { name: "Make cam an administrator?" });
  await confirm(alex, "not my password");
  await making.getByRole("alert").getByText("This isn’t your current password.").waitFor();
  assert.equal(await cam.page.getByText("You have an account here").count(), 1);
  await loseReply(alex.page, "accounts/administrators");
  await confirm(alex, workspacePassword);
  await making.getByText("Could not confirm the change. Try again.").waitFor();
  await confirm(alex, workspacePassword);
  await making.waitFor({ state: "detached" });
  await administers(alex, "cam");

  // The other one has the administration at once, and helps the first one back in.
  await cam.says("You’re an administrator");
  await administers(cam, "cam");
  await choose(cam, "alex", "Make a password link");
  await confirm(cam, workspacePassword);
  const link = await cam.page.getByLabel("Link for alex", { exact: true }).inputValue();
  const elsewhere = await place.open(430, 800);
  await elsewhere.page.goto(link);
  await elsewhere.titled("Set a new password");
  await elsewhere.page.getByLabel("New password", { exact: true }).fill(fresh);
  await elsewhere.button("Set password").tap();
  await elsewhere.titled("Your new password is set");
  await alex.says("Your session ended. Sign in again.");
  await enter(alex, "alex", fresh);
  await alex.titled("North");
  await settings(alex, "You");
  await alex.says("A new password was set with a link from cam");

  // Alex stops, and Cam is the only one now.
  await alex.button(instance).tap();
  await choose(alex, "alex", "Remove as administrator");
  await alex.page.getByRole("alertdialog", { name: "Stop being an administrator?" }).waitFor();
  await confirm(alex, fresh);
  await alex.says("You have an account here");
  await alex.page.getByRole("heading", { name: "Accounts" }).waitFor({ state: "detached" });
  await alex.button("You").tap();
  await alex.says("You stopped being an administrator");
  await cam.page.reload();
  await settings(cam, instance);
  await cam.button("More for alex").waitFor();
  assert.equal(await cam.button("More for cam").count(), 0);
  await forgets(link.split(".").at(-1)!, elsewhere, cam);
  await running.stop();
}
