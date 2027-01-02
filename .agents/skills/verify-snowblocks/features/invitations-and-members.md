# Invitations and members

Everyone in a workspace sees who else is in it. The Owner and Admins invite people with a link, give them roles and remove them. The link is the only way to get an account after the first setup.

## Sub-features

- **The list of members** for every role: name, photo, username, email address and role. It changes on open pages without a reload.
- **Invite** with a role. The link works once, for 7 days.
- **Join** with a new account or the one a person has.
- **New link** and **Revoke** for an open invitation.
- **Roles** and **removal**, felt at once on open pages.
- **From an agent**, the program should ask its person before it invites, renews a link, gives a role or removes someone. The tools are marked for that. No agent can make someone an Admin, whether with an invitation, a new link or a role. It is told that only the person can.

## How to get to it

- Invite: **Settings**, then **Workspace**, then **Invite a teammate**. Or the same button in **Get started**.
- Join: open the link. Or paste it at `/join`, which is **Join a workspace** in the workspace menu and in search. In [the desktop app](desktop-connection.md) also on the first screen.
- Roles and removal: the list under **Team** in the same settings. Editors and Viewers see the same list without controls, and no **Invitations**.

## Commands and tools

| Command | Tool |
| --- | --- |
| `member list` | `member_list` |
| `member role` | `member_role` |
| `member remove` | `member_remove` |
| `invite create` | `invite_create` |
| `invite list` | `invite_list` |
| `invite renew` | `invite_renew` |
| `invite revoke` | `invite_revoke` |
| `invite accept` | `invite_accept` |

## Driving it

```sh
just snowblocks invite create viewer -w Tidewell --as felix
just snowblocks invite create admin -w Tidewell --as nora
LINK=$(just snowblocks invite create editor -w Tidewell --as nora | jq -r .link)
echo "${LINK##*.}" | just snowblocks api previewInvitation --secret -
echo "$LINK" | just snowblocks invite accept - --as oscar
just snowblocks block list -w Tidewell --as oscar
```

Felix may not invite, and Nora may not invite an Admin. The preview names Tidewell, Nora with name and username, and the role without using the link up. Oscar has `joined` and reads the blocks.

```sh
just snowblocks member list -w Tidewell --as nora
just snowblocks member role oscar viewer -w Tidewell --as nora
just snowblocks member role adam editor -w Tidewell --as nora
just snowblocks member remove oscar -w Tidewell --as nora
just snowblocks member remove oscar -w Tidewell --confirm oscar --as nora
just snowblocks block list -w Tidewell --as oscar
```

The list has `username`, `name`, `email`, `photo` and `role` of each member, and `account_id` for the owner of a record. With `--as mia`, a Viewer, it is the same list. `invite list --as mia` is refused with `forbidden`. Nobody can change the Owner. Without `--confirm` the removal changes nothing. Oscar is refused after it.

```sh
FIRST=$(just snowblocks invite create viewer -w Tidewell --as nora)
ID=$(echo "$FIRST" | jq -r .invitation.invitation_id)
SECOND=$(just snowblocks invite renew "$ID" -w Tidewell --as nora)
ID=$(echo "$SECOND" | jq -r .invitation.invitation_id)
echo "$FIRST" | jq -r .link | just snowblocks invite accept - --as oscar
just snowblocks invite revoke "$ID" -w Tidewell --as nora
echo "$SECOND" | jq -r .link | just snowblocks invite accept - --as oscar
just snowblocks invite list -w Tidewell --as nora
```

The first link is refused with `invitation_replaced`, and the second with `invitation_revoked`.

```sh
LINK=$(just snowblocks invite create viewer -w Tidewell --as nora | jq -r .link)
printf '%s\n' "${LINK##*.}" "quiet harbour lantern 9" | just snowblocks api joinWithInvitation --secret - --username lena --email lena@tidewell.example --password -
just snowblocks workspace list --as lena
```

Lena has an account, is signed in and is a Viewer. She stays until the next `just fresh`. The commands for people leave joining as a new person to the browser and the app, so this uses `api`.

In a browser as `adam`, **Invite a teammate** has **Role for the invitation** and **Create link**. Open the address in **Link for an Editor** in a session where nobody is signed in. **Join Tidewell** names Adam and the role. Fill **Username**, **Email address** and **Password** and choose **Create account and join**. The new member lands in Tidewell, and Adam's open settings show them under **Team** and **Accepted by** under **Invitations** without a reload. They are named by their username until they choose a name, as [sign-in and sessions](sign-in-and-sessions.md) shows. Change **Role of** that member to Admin, and **Edit** appears on the page of every block. After **Remove**, their page says **Your access to this workspace ended**.

### Hand over records

```sh
just snowblocks member list --records-of felix -w Tidewell --as nora
just snowblocks member remove felix --records-to nora -w Tidewell --as nora
just snowblocks member remove felix --records-to nora --confirm felix -w Tidewell --as nora
just snowblocks member remove felix --records-to nora -w Tidewell --as adam
```

Choose an Editor, Admin or Owner from the team, or `me`. The first answer counts contacts, companies, deals (also won and lost) and open tasks. The second asks before removing anyone. Access ends first. Up to 500 records go in one save. Above 500, try `--wait` and press Ctrl+C. The job continues. Use `job show ID` to see how far it got and `job stop ID` to stop it. Run the last command to hand over the rest. If everything went over, it says there is no such member. The tools take `records_of` on `member_list` and `records_to` on `member_remove`.

In the app, **Remove** asks who gets their records and open tasks, with the person who removes them chosen. It does not ask where there is nothing to hand over, and says so if it could not count. Once the server accepts a large handover it continues even after the window closes. Below the members, **Left** then names them with how much is still theirs, and **Hand over** goes on, also for another Admin and after a reload. Only the Owner and Admins see it. To see it with more than one part, give Félix more than 500 contacts with `record add contact -`.

Without a choice, records and open tasks stay with the person who left. `member list` names them under `left_with_records`. The answer says how many and how to hand them over later. Finished tasks and the trash stay with them either way. Check the history as the new owner. An undo names the former owner and counts what could not go back in `not_returned`. Invite the person again and a different part can go back.

## Gotchas

- The link is only in the answer that made it. `invite renew` gives another one, and the record hides both.
- `api` takes the secret, which is the part of the link after the last dot.
- A member who accepts another link keeps their role, answers `"joined": false`, and the link stays good.
- `invite list` has the accepted ones of the seed too.
- Nobody but the Owner can invite an Admin or change one.
- **Your access to this workspace ended** is only on a page that was open. After a reload it says **Workspace unavailable**.
