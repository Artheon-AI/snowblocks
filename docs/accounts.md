# Look after accounts

Every Snowblocks instance has its own accounts. Someone with an account at two instances has two passwords, and what happens to one changes nothing about the other. [ADR 4](adr/0004-accounts-and-sign-in.md) says why it works like this.

## Set it up

There is nothing to set up. Snowblocks sends no messages, so people hand over links in a way they already use with each other. The links lead to the address that you chose when you [set up the server](server.md#run-it), so others can open them only if they reach that address.

Make a second person an administrator as soon as there is one whom you trust with it. Then you can help each other when one of you forgets their password. While you are the only one, make sure you can reach the machine that runs Snowblocks, because only that gets you back in.

## Have several administrators

Under **Settings → Snowblocks instance**, in a browser, the menu beside a name has **Make administrator** and **Remove as administrator**. In a terminal it is `snowblocks admin add PERSON` and `snowblocks admin remove PERSON`. Both ask for your own password.

All administrators have the same powers, also over each other, and any of them can remove you. It gives nobody access to a workspace. You can stop being one yourself, but the last one has to stay. When someone stops or is removed, every link that they made and that nobody used yet stops working.

## After an update from an earlier version

Everyone stays signed in, and every password, invitation, session and copied link works as before. The database moves forward by itself, and an earlier build refuses to start on it.

A database from before the first release cannot be carried over. Snowblocks changes nothing in it, says so in its log, and shows that the instance needs attention. Start again with an empty database. In a checkout, stop Snowblocks and run `just reset-db`, which deletes every account and workspace.

## What signs you in, and what others see

Everyone has a username and an email address, and signs in with either. Upper and lower case make no difference. No two accounts of an instance have the same one.

Nobody confirms an address and nothing is sent to it, so it proves nothing about a person. Do not give someone access because of the address they entered. They change it under **Settings → You** with their password, or with `snowblocks account email ADDRESS`. The new one signs in at once, and the old one no longer does.

Everyone also has a **name**, which starts as the username. The people of their workspaces see it, with the username, the photo, the email address and the role, and so do their agents. Whoever looks after the accounts sees the name and the username. Someone who left a workspace is still named where a contact or its history names them, with nothing but the name and the username. The name signs nobody in. They change it under **Settings → You** without a password, or with `snowblocks account name NAME`, and everyone who sees it has the new one at once. The username never changes.

They can also set a **photo** there, or with `snowblocks account photo FILE`. The people of their workspaces see it beside the name. The Owner and Admins set the **picture** of a workspace under **Settings → Workspace**, or with `snowblocks workspace picture FILE`, and every member sees it. A PNG, JPEG or WebP image of up to 5 MB and 25 million pixels works. Snowblocks cuts a square from the middle, keeps only a small copy of that in its database, and drops everything else in the file, such as where a photo was taken.

Two people can choose the same name, and someone can choose the name of somebody else. So a name never stands alone where it matters who it is: the username is always beside it. Look at the username before you give somebody a role, make them a link or hand over a workspace. Commands take the username and not the name.

## Sign in from a terminal

`snowblocks login ADDRESS` shows a link and a code. Open the link on any device, sign in there, compare the code and select **Allow**. Only do it if you started it yourself, because the terminal can then do everything you can. Its name is what it says about itself. Nobody has checked it.

The link and the code open no account. But someone else at the same instance who sees the link in time can allow it as themselves, and the terminal is then signed in as them. So look at the name that `login` answers with. Only the terminal that asked can collect the session, once and within 10 minutes. If it is collected a second time, someone may have copied its secret, so the session ends.

`snowblocks status` says where you are signed in, as whom, and where the session is kept. It lasts 30 days. `snowblocks logout` ends it at the instance and removes it from the machine. If the instance cannot be reached, it is removed all the same, and the command says that the session may still be open. End it then in the app, where **You → Active sessions** lists it as **CLI on** and the name of the machine. Signing in again to the same address ends the session before it. `snowblocks account sessions` lists every place where you are signed in to that instance, and `snowblocks account end SESSION` ends one.

Another machine is only reached over HTTPS, and its certificate is always checked. If your company makes its own certificates, name the file with them in `SSL_CERT_FILE`.

### Without a terminal

For a program, such as an agent, `login` prints the link, the code and the next command as JSON and ends at once. It does the same in a terminal with `--json`. That next command waits for the answer. It can be stopped and run again while the link works, and `snowblocks status` shows it until then.

Several agents of one user can ask at the same time. Each goes on with its own `next_command`, which names its code. They share one sign-in for each instance, though, and whoever signs in last takes the place of the one before. To let them work as different people, give each a folder of its own with `SNOWBLOCKS_CONFIG_DIR`.

| What happened | Exit code | `error` |
| --- | --- | --- |
| Signed in | 0 | |
| Someone chose **Don’t allow** | 1 | `sign_in_refused` |
| Nobody answered in time | 1 | `sign_in_expired` |
| The browser that allowed it was logged out, or its password changed, before the terminal collected the session | 1 | `sign_in_unknown` |
| The session was collected a second time, so it ended | 1 | `sign_in_used` |
| Several logins wait, and none was named | 2 | `unclear_login` |
| Another command finished this login, or someone signed out | 2 | `nothing_to_wait_for` |
| The instance stopped answering | 2 | `no_answer` |

### Work at several instances

Sign in at each instance once. Then a command looks for its instance here, and takes the first that says something:

1. `--on ADDRESS` in the command
2. `SNOWBLOCKS_ON` in the environment
3. the file `.snowblocks.json` in the folder where you are, or in the nearest one around it
4. your default, from `snowblocks instance use ADDRESS`
5. the only one you are signed in to

For the workspace it is the same order, with `-w NAME`, `SNOWBLOCKS_WORKSPACE`, the same file, `snowblocks workspace use NAME` and the only one you have. Each instance has a default workspace of its own.

If all of that leaves several, the command sends nothing and lists them. Every answer says where it acted and why, and `snowblocks status` says it before you do anything. `snowblocks open` opens that instance in the browser.

You write the file of a folder yourself. The workspace can be left out:

```json
{ "instance": "https://snowblocks.example.com", "workspace": "North" }
```

It holds no session, so it can be shared with the folder. It only chooses between instances where you are signed in. With any other address every command stops, so a folder from someone else cannot send you to a place you do not know.

A session belongs to one address and the instance that was there when you signed in. If another one answers at that address, it gets nothing, and you have to sign in again. Your defaults for the one before are then gone.

An instance can have [a domain beside its IP address](server.md#use-your-own-domain), and you sign in at each address once. When you sign in at the second one, the program asks the instance at the first one whether both are its own. If so, your commands use the new address from then on, with the workspace you chose. Nothing changes if only the new address says so. `snowblocks address show` shows both. If you change or remove the domain while your commands go there, they go to the address that is left from then on, and the answer says whether you have to sign in there.

If your default workspace is deleted or you leave it, commands stop until you choose again. They never take another one instead. After `logout` your default instance stays the same, so commands do not turn to another one.

| What happened | `error` |
| --- | --- |
| Several instances fit | `unclear_instance` |
| Several workspaces fit | `unclear_workspace` |
| The folder names an instance where you are not signed in | `unknown_instance` |
| Another instance answers at the address | `other_instance` |
| The workspace you chose is gone | `chosen_workspace_gone` |

The exit code is 2 for all of them, and `choices` lists what there is, where there is a choice.

### Where the session is kept

The session is in the keychain of a Mac, or in the keyring of a Linux desktop. Without one, such as on a server, it is in `~/.config/snowblocks/sign-ins.json`, which only you can read. Whoever has this file is then signed in as you. `SNOWBLOCKS_CONFIG_DIR` names another folder, and `SNOWBLOCKS_KEYCHAIN=off` always uses the file.

macOS gives an entry without a question only to the program that made it. A program without a signature counts as another one after every build, so macOS asks once you replace it. Sign in again if you do not want to allow it. Over SSH, where nobody sees the question, use the file.

When the keychain does not let go of an old entry, `login` and `logout` say so, and `left_in_keychain` names it. Delete it there yourself.

## Let an agent work for you

An agent such as Claude Code or Codex can do in Snowblocks almost everything that you can. Give it the address of your instance with `/mcp` at the end, and let it sign in. **Settings → You → Agents** has these commands with your address:

```sh
claude mcp add --scope user --transport http snowblocks https://snowblocks.example.com/mcp
claude mcp login snowblocks
```

```sh
codex mcp add snowblocks --url https://snowblocks.example.com/mcp
```

It opens a page in your browser. That page shows what the agent calls itself, the instance, the account it will use and where the access goes. Nobody has checked the name, so select **Allow** only if you just started this. If you select **Don’t allow** or close the page, nothing is connected. The page works for 10 minutes and one answer.

The agent can then do what you can, in every workspace of yours. It can never change your password, sign in anyone else, make someone an Admin, hand over or delete a workspace, or erase a record for good. If you ask for one of the last four, it tells you where you do it yourself: in **Settings → Workspace**, under **CRM → Trash**, or with `snowblocks` in a terminal. It also has no tools for what asks for your password, changes a photo or workspace picture, or sets the domain. What you may not do, it may not do either. Its access ends when you disconnect it or change your password, or when it was not used for 90 days. Logging out the browser that allowed it does not end it.

An agent can add and read text files directly, up to 20,000 characters. For a longer text it gets the first 20,000 and a command for the whole file. For other files it needs a terminal. The command carries a secret for one transfer that expires after ten minutes. Keep it out of shared logs and shell history. Anyone who can see the command while it runs may be able to use it.

An agent also reads what others wrote in Snowblocks. A text can mislead it into something that you did not want. So let it ask you before it changes who belongs to a workspace, deletes something or shares it with everyone. Snowblocks marks what your agent should ask you first: inviting someone or making a new link for them, changing a role, removing a member, leaving a workspace and sharing a personal block. Claude Code then asks you each time, whatever you allowed before. **The marks only help in a program that respects them.** Snowblocks cannot tell whether you were asked. ChatGPT made an invitation in our trial as soon as we told it to, and asked nothing. Its settings for a plugin have **Allow read-only tools**, with which it asks before each change, as it says there. Choose that for Snowblocks.

An agent that has a terminal can also run `snowblocks` there. If you signed in there, it can do everything that you can type, and these limits do not hold.

You can also ask it who did what. It sees who made an invitation and who joined with it, who belongs to a workspace, and what an administrator changed about your account. Snowblocks does not show who changed a block, so an agent cannot tell you either.

An instance with [a domain beside its IP address](server.md#use-your-own-domain) is two addresses for an agent. It works at the one that you gave it. Connect it again if you want it to use the other one. A chat that runs in the cloud can only reach an instance with a public address. ChatGPT also takes no address that is only an IP, so give the instance a domain for it.

### See and disconnect your agents

The same page lists the agents that are connected, with the day you allowed each and when it last did something. **Disconnect** ends one at its next request, also when its access would have lasted longer. What it did stays. In a terminal, and for an agent:

```sh
snowblocks agent list
snowblocks agent disconnect "Claude Code (snowblocks)"
```

If two have the same name, name one by the start of its ID, which `agent list` shows then. Nobody else sees your agents, and no administrator can disconnect them. An administrator who has to stop one makes [a link for a new password](#someone-forgot-their-password), and using it ends every agent of that account.

A program that you connect a second time can be there twice. The dates say which one is the old one.

[ADR 11](adr/0011-agents.md) says why it works like this.

## Someone leaves a workspace

The Owner can remove any other member. An Admin can remove Editors and Viewers. Check how much belongs to someone and choose who gets it with these commands.

```sh
snowblocks member list --records-of nora -w Tidewell
snowblocks member remove nora --records-to felix -w Tidewell
```

Use usernames. The second command asks you to confirm the person who leaves. In a script add `--confirm nora` after checking the counts and the new owner.

Access ends first, on every device and for every agent. The account stays. Contacts, companies, deals and open tasks then go to the member you chose, up to 500 at a time. Won and lost deals go over too, and the history keeps who owned them before. Finished tasks and records in the trash stay with their owner. What someone wrote and who did the work stay in the history.

Choose a member who can edit, or use `me` to take the records yourself. Without `--records-to`, or if someone leaves on their own, all their records stay with them. Run the same command with `--records-to` later to finish an interrupted handover or pick up records brought back from the trash. Another Admin can finish it too. If the person has joined again, removing them ends their new membership.

Each save appears in Recent changes. An undo leaves an assignment alone if the old owner is gone and says how many records could not go back to them.

## Someone forgot their password

| Who | What to do |
| --- | --- |
| Anyone, also an instance administrator | Another instance administrator chooses **Make a password link** in the menu beside their name under **Settings → Snowblocks instance**, in a browser, or runs `snowblocks admin link PERSON`, and gives them the link. It works once, for 24 hours. An administrator without a workspace finds the same under **Account** at the bottom of the page |
| The only instance administrator | [Set a new one](server.md#an-administrator-lost-the-password) on the machine that runs Snowblocks. In a checkout, use `just recover-admin` |

Send a link only to the person it is for, in a way you already use with them. Call them if you are not sure that they asked: whoever has the link can set the password. A newer link that you make ends the one before, and **Cancel the link** or `snowblocks admin unlink PERSON` ends it at once.

**Forgot your password?** on the sign-in page says whom to ask. It says the same to everyone and asks for no username, so nobody learns from it who has an account.

## What ends which session

| What happened | What ends |
| --- | --- |
| Someone changes their password | Every other session of theirs, in browsers, desktop apps and terminals, the access of every agent of theirs, and every link to set a new one. A terminal or an agent that was allowed and did not collect its access yet gets none. The browser, app or terminal they used stays signed in |
| A new password is set with a link | Every session of theirs, and the access of every agent |
| `snowblocks server recover`, or `just recover-admin` in a checkout | Every session of that administrator, and the access of every agent |
| Someone logs out a browser | That session, and a terminal's request that it allowed, if the terminal did not collect its session yet |
| A terminal's session is collected a second time | That session |
| An agent collects its access a second time, or renews it twice with the same secret | The access of that agent |
| Someone disconnects an agent of theirs | The access of that agent |
| An agent does nothing for 90 days | Its access |
| Someone changes their email address | Nothing |
| An administrator makes or cancels a link | Nothing |
| Someone becomes an instance administrator | Nothing |
| Someone stops being one, or is removed | No session. Every open link for a new password that they made |

A page that is open hears of it at once, and says that the session ended. Unsaved changes can be lost. [Notes wait in the browser](using.md#when-the-connection-drops) until you sign in again. Copy them before logging out.

## What an administrator can and cannot do

An instance administrator can make and cancel a link for anyone else, and make and remove administrators. They need their own password for all of it, except to cancel a link. They also create workspaces and set the domain. They cannot see or choose a password, or open a workspace that they are not a member of. They see the email address of somebody only in a workspace that both belong to.

They could use a link they made. Nothing can prevent that, so it is never hidden. The person finds it for 30 days under **Recent changes** in their settings, and also who made them an administrator or ended that. What happened several times in a day is one line with a count, so nothing can push it out of the list. The Owner and Admins of their workspaces see beside their name for 30 days that a new password was set with a link, and from whom, or that it was replaced on the machine that runs Snowblocks.

The Owner and Admins of a workspace cannot do anything to an account. They can remove someone from the workspace.

## You suspect that someone got in

**One account.** Its owner changes the password under **Settings → You**, or with `snowblocks account password`. If they cannot sign in, make them a link. Either signs out whoever else is there. Then they look at **Recent changes**. Then look in each of their workspaces at who is a member and at the open invitations. Somebody who had the account can have invited a second one, which stays when the first is closed. Remove whoever nobody knows, and revoke the invitations.

**An administrator's account.** Another administrator removes them as administrator first, which also ends the links they made, and then makes them a link. If there is no other one, use `snowblocks server recover` on the machine, or `just recover-admin` in a checkout. Then look under **Accounts** for administrators and links that nobody of you made, remove them. In their workspaces, look at the members and the open invitations as well. What was done with every account is in the [database](restore.md#open-the-database-while-snowblocks-is-stopped), which can also run for this:

```sql
SELECT e.at, a.username, e.what, b.username AS by
FROM account_events e
JOIN accounts a ON a.id = e.account_id
LEFT JOIN accounts b ON b.id = e.by
ORDER BY e.at DESC LIMIT 100;
```

**The whole instance, or a copy of its database.** Someone who has the database can try to guess passwords from it, for as long as they like. It has no password, link, code or session in a form that works by itself.

1. Close the way they got in.
2. Stop Snowblocks and run the statements of step 3 in [Go back to a copy](restore.md). They sign out everyone, disconnect agents and end open links and file transfers.
3. Replace the password of every instance administrator with `snowblocks server recover`, or `just recover-admin` in a checkout. Do it before you start Snowblocks, because a password that was guessed works again from then on. It needs only the database.
4. Start Snowblocks and ask everyone to change their password.
5. Invite again whoever has not joined yet. The invitations that were open have ended.

## Limits

These are counted in the database, so a restart forgets none of them.

| What | How often |
| --- | --- |
| Signing in to one account | 6 failed attempts in a minute, whoever makes them and whichever name they use |
| Entering the current password when signed in | 6 failed attempts in a minute for that person |
| Asking for email addresses that others have, when signed in | 6 in a minute, 20 in a day for that person |
| Setting a password with one link that works | 6 at the same moment |
| Signing up with one invitation | 6 failed attempts in a minute, 20 in a day. A new invitation works at once |
| Links that are not real, and secrets of terminals that never asked | 30 in a minute for the whole instance |
| Terminals that ask for a sign-in | 300 in a minute for the whole instance |
| Agents that say who they are for the first time | 60 in a minute for the whole instance |
| Agents that ask for access | 60 in a minute for the whole instance |

A stranger can therefore keep someone from signing in for as long as they keep trying the name. Someone who changes to the other name after six failed attempts reads that the entries are wrong, also when they are right. Saying more would tell strangers which names belong together. It is over after a minute. Sessions that are open go on working, and an administrator can still make a link. Put a [limit by network address](#limit-strangers-in-the-proxy) into your HTTPS proxy if that happens.

A stranger who asks for 300 links in a minute keeps other terminals from starting a sign-in for as long as they go on. Nobody else notices: these requests wait in a line of their own, open sessions go on working, people sign in with their password, and a terminal that already has its link still gets its answer. The same limit in the proxy stops a single stranger long before that. Requests are deleted within two hours after they expire.

It is the same with agents. A stranger who uses up their limits keeps new agents from connecting for that long, and those that are connected go on. What an agent said about itself is deleted after a day if nobody allowed it, and otherwise a year after it last had access, because it comes back with the same ID.

Checking a password takes memory and processor time on purpose, so only four are checked at once: two for sign-ins, and two for people who have shown a session, a link, an invitation or a setup code that works. In each group up to 64 wait, for at most four seconds. Whoever does not get their turn reads that the instance is busy, nothing happened, and the attempt does not count. Many sign-ins cannot keep someone from changing a password or using a link.

After 60 failed attempts to sign in within a minute, whatever the names, every sign-in waits four seconds longer. Strangers can then test at most 16 passwords in a second. If they send more than that, others who sign in read that the instance is busy too. Your proxy [has to stop them](#limit-strangers-in-the-proxy).

### Limit strangers in the proxy

This allows each network address 20 attempts at once and 20 more a minute, and leaves the rest of Snowblocks alone. People behind one shared address count together, so raise the numbers for a large office. Whoever goes over reads that there were too many attempts and to wait a minute.

With nginx, the first line goes beside the `server` block and the rest into it:

```nginx
limit_req_zone $binary_remote_addr zone=snowblocks:10m rate=20r/m;

proxy_set_header Host $http_host;
location ~ ^/(api/(claim|sign-in|password/|invitations/|terminal-sign-in/start)|oauth/(register|authorize)) {
    limit_req zone=snowblocks burst=20 nodelay;
    limit_req_status 429;
    error_page 429 = @limited;
    proxy_pass http://127.0.0.1:3001;
}
location @limited {
    default_type application/json;
    return 429 '{"error":"rate_limited"}';
}
```

Caddy needs a build with the [caddy-ratelimit](https://github.com/mholt/caddy-ratelimit) module. Add this to the block of the site. It allows 20 attempts in any minute:

```caddyfile
@strangers path /api/claim /api/sign-in /api/password/* /api/invitations/* /api/terminal-sign-in/start /oauth/register /oauth/authorize
rate_limit @strangers {
    zone snowblocks {
        key {remote_host}
        events 20
        window 1m
    }
}
handle_errors 429 {
    header Content-Type application/json
    respond `{"error":"rate_limited"}` 429
}
```

### What a stranger can still learn

Whoever has a working invitation can find out whether a username or an email address is taken, 20 times a day. So can someone who has an account, for email addresses.
