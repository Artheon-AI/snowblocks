# Invitations and members

The Owner and Admins invite people with a link, give them roles and remove them. The link is the only way to get an account after the first setup.

## Sub-features

- **Invite** with a role. The link works once, for 7 days.
- **Join** with a new account or the one a person has.
- **New link** and **Revoke** for an open invitation.
- **Roles** and **removal**, felt at once on open pages.

## How to get to it

- Invite: **Settings**, then **Workspace**, then **Invite a teammate**. Or the same button in **Get started**.
- Join: open the link. Or paste it at `/join`, which is **Join a workspace** in the workspace menu and in search.
- Roles and removal: the list under **Team** in the same settings. Editors and Viewers do not see it.

## Driving it

```sh
SECRET=$(openssl rand -hex 16)
just snowblocks api createInvitation --as felix --workspace Tidewell --role viewer --secret $SECRET
just snowblocks api createInvitation --as nora --workspace Tidewell --role admin --secret $SECRET
just snowblocks api createInvitation --as nora --workspace Tidewell --role editor --secret $SECRET
just snowblocks api previewInvitation --secret $SECRET
just snowblocks api acceptInvitation --as oscar --secret $SECRET
just snowblocks api listBlocks --as oscar --workspace Tidewell
```

Felix may not invite, and Nora may not invite an Admin. The preview names Tidewell, nora and the role without using the link up. Oscar has `joined` and reads the blocks.

```sh
just snowblocks api listMembers --as nora --workspace Tidewell
just snowblocks api changeMemberRole --as nora --workspace Tidewell --member oscar --to viewer
just snowblocks api changeMemberRole --as nora --workspace Tidewell --member adam --to editor
just snowblocks api removeMember --as nora --workspace Tidewell --member oscar
just snowblocks api listBlocks --as oscar --workspace Tidewell
```

Nobody can change the Owner. Oscar is refused after the removal.

```sh
FIRST=$(openssl rand -hex 16)
SECOND=$(openssl rand -hex 16)
ID=$(just snowblocks api createInvitation --as nora --workspace Tidewell --role viewer --secret $FIRST | jq -r .invitation_id)
ID=$(just snowblocks api replaceInvitation --as nora --workspace Tidewell --invitation-id $ID --secret $SECOND | jq -r .invitation_id)
just snowblocks api previewInvitation --secret $FIRST
just snowblocks api previewInvitation --secret $SECOND
just snowblocks api revokeInvitation --as nora --workspace Tidewell --invitation-id $ID
just snowblocks api previewInvitation --secret $SECOND
just snowblocks api listInvitations --as nora --workspace Tidewell
```

The first secret is refused with `invitation_replaced`. The second still invites a Viewer, and is refused with `invitation_revoked` after the end.

```sh
SECRET=$(openssl rand -hex 16)
just snowblocks api createInvitation --as nora --workspace Tidewell --role viewer --secret $SECRET
echo "quiet harbour lantern 9" | just snowblocks api joinWithInvitation --secret $SECRET --username lena --email lena@tidewell.example --password -
just snowblocks api listWorkspaces --as lena
```

Lena has an account, is signed in and is a Viewer. She stays until the next `just fresh`.

In a browser as `adam`, **Invite a teammate** has **Role for the invitation** and **Create link**. Open the address in **Link for an Editor** in a session where nobody is signed in. **Join Tidewell** names Adam and the role. Fill **Username**, **Email address** and **Password** and choose **Create account and join**. The new member lands in Tidewell, and Adam's open settings show them under **Team** and **Accepted by** under **Invitations** without a reload. Change **Role of** that member to Admin, and **Add a block** appears in their rail. After **Remove**, their page says **Your access to this workspace ended**.

## Gotchas

- `just snowblocks` never gets a link. You choose the secret, and the link is the web address with `/join#INSTANCE_ID.SECRET`.
- A secret belongs to one invitation for good. Using it again is refused with `operation_reused`. Draw a new one each time.
- A member who accepts another link keeps their role, answers `"joined": false`, and the link stays good.
- `listInvitations` starts with the accepted ones of the seed.
- Nobody but the Owner can invite an Admin or change one.
- **Your access to this workspace ended** is only on a page that was open. After a reload it says **Workspace unavailable**.
