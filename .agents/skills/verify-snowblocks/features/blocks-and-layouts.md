# Blocks and personal layouts

A workspace has blocks that lead to the apps a team uses. Everyone sees those of the workspace, and each member arranges them in a rail of their own. A member can add personal blocks that only they see.

## Sub-features

- **Add, edit, remove**, for the Owner and Admins.
- **All of them on one page** in Settings, for the Owner and Admins, also those off their own rail. It has no personal blocks and does not mention any.
- **Personal blocks**, which any member adds, edits and removes for themselves. Nobody else is told, whatever their role.
- **Share with everyone:** the Owner and Admins give the workspace a personal block of theirs, for good. What happened to it before stays theirs.
- **Ready-made apps:** a block made from one has its logo, or a letter or symbol instead. The command line adds one by name, and the app has [a window for several](adding-apps.md).
- **Open:** a block's page shows the address, and its link opens the app.
- **Live changes:** open pages of others follow without a reload.
- **Conflicts:** a second change to the same field is never saved over the first.
- **Personal layout:** order and folders, the same on all devices of one member.
- **Off the rail:** any member takes a block off their own rail and puts it back. Nobody else notices.

## How to get to it

- Open: the block in the rail, or search with **Search** or Cmd+K or Ctrl+K. In a folder, open the folder first.
- Add: the plus at the end of the rail. See [Adding apps](adding-apps.md).
- Edit and remove: **Edit** and **Remove from workspace** on the block's page. The menu of a tile has **Edit…** and **Remove from workspace…** too. Removing asks first. A personal block has a small person on its tile, **Edit…** and **Remove…** in the menu, and **Personal** beside its name on its page.
- Share: **Share with everyone…** in the menu of a personal block, or **Share with everyone** on its page, for the Owner and Admins. It asks first. It is missing while everyone has the same app at the same address. A form or a question about the block that is open on another device asks again, with **Save for everyone** or **Remove for everyone**.
- List, add, edit and remove: **Settings**, then **Workspace**, then **Blocks**. Editors and Viewers have no such page. In the command line it is `block list`, `block add`, `block edit` and `block remove`.
- Arrange: drag in the rail. Or open the menu of a block or folder with a right click or Shift+F10, then **Move to**. The same menu has **Folder settings** on a folder and **Reset your rail…**.
- Take off: **Remove from my rail** in the menu of a tile. Put back: **Undo** in the notice, **Put back on my rail** on the block's page, the plus at the end of the rail, or a reset, which puts all of them back.

## Commands and tools

| Command | Tool |
| --- | --- |
| `block list` | `block_list` |
| `block add` | `block_add` |
| `block edit` | `block_edit` |
| `block share` | `block_share` |
| `block remove` | `block_remove` |
| `block arrange` | `block_arrange` |
| `block watch` | None. It goes on for as long as someone looks, and a tool has to answer within seconds. |

## Driving it

```sh
AT=$(just snowblocks block list -w Tidewell --as mia | jq .position)
just snowblocks block add Notes notes.example --colour slate --icon book -w Tidewell --as adam
just snowblocks block edit Notes --name "Team notes" -w Tidewell --as nora
just snowblocks block watch --after $AT --changes 2 -w Tidewell --as mia
just snowblocks block remove "Team notes" -w Tidewell --as nora
just snowblocks block list -w Tidewell --as mia
```

Mia is told of both changes in order, one line for each, and then `"ended": "changes"`. The last list has no Team notes.

```sh
just snowblocks block apps CRM --as nora
just snowblocks block apps GoHighLevel --as nora
just snowblocks block add Notion --name "Board notes" -w Tidewell --as nora
just snowblocks block add Salesforce --part acme -w Tidewell --as nora
just snowblocks block edit Salesforce --icon none --name Accounts -w Tidewell --as nora
just snowblocks block edit Accounts --icon logo -w Tidewell --as nora
just snowblocks block add n8n -w Tidewell --as nora
```

The first two list six CRMs and HighLevel. Board notes has `"app": "notion"` and `"glyph": "logo"`, and Accounts opens `acme.my.salesforce.com` with its logo again in the end. The last is refused with `part_missing`, because every customer of n8n has another address. In a terminal a person is asked for their part. The seed has two blocks for Notion, **Wiki** and **Client wiki** in Adam's folder **Knowledge**, and n8n with an address of Tidewell's own. **Handbook**, **Analytics** and **Xero** are apps of their own with a symbol.

In a browser, open **Client wiki** and **Edit**. **Icon** starts with **Notion logo** and **First letter**. **Colour** appears once another icon than the logo is chosen.

```sh
just snowblocks block edit Linear --name Taken -w Tidewell --as felix
just snowblocks block edit Linear --name Taken -w Tidewell --as oscar
just snowblocks block edit Linear --name Tasks -w Tidewell --as nora
just snowblocks api editBlock --as adam --workspace Tidewell --block Tasks --version 1 --set '{"name":"Old view"}'
just snowblocks block edit Tasks --name Linear -w Tidewell --as adam
```

Felix, an Editor, and Oscar, an outsider, are refused with `forbidden`. The edit from an old version is refused with `block_changed`.

Felix has the personal blocks **My Gmail** and **Canva**, and Mia has **Travel**:

```sh
just snowblocks block list -w Tidewell --as felix
AT=$(just snowblocks block list -w Tidewell --as felix | jq .position)
just snowblocks block add Notion --name "My notes" --personal -w Tidewell --as felix
just snowblocks block watch --after $AT --changes 1 -w Tidewell --as felix
just snowblocks block watch --after $AT --seconds 2 -w Tidewell --as adam
just snowblocks block edit "My notes" --name Found -w Tidewell --as adam
just snowblocks block remove "My notes" -w Tidewell --as felix
```

Felix's list has the workspace's Gmail and his own, which has `"personal": true`. His watch tells of My notes and Adam's of nothing. For Adam there is no block My notes. The command line looks names and IDs up in the list of the person who asks, so what the server answers about an ID is compared in `apps/web/test/personal.mts`. Mia can do all of this as a Viewer. Without `--personal` she is refused.

Adam, the Owner, tries an app by himself and then gives it to everyone:

```sh
AT=$(just snowblocks block list -w Tidewell --as mia | jq .position)
just snowblocks block add Attio --name "Trying it" --personal -w Tidewell --as adam
just snowblocks block edit "Trying it" --name "Team desk" -w Tidewell --as adam
just snowblocks block arrange "Team desk" --after Slack -w Tidewell --as adam
just snowblocks block share "Team desk" -w Tidewell --as adam
just snowblocks block share "Team desk" --confirm "Team desk" -w Tidewell --as adam
just snowblocks block watch --after $AT --seconds 2 -w Tidewell --as mia
just snowblocks block list -w Tidewell --as adam
just snowblocks block share "Team desk" --confirm "Team desk" -w Tidewell --as adam
just snowblocks block share "My Gmail" --confirm "My Gmail" -w Tidewell --as felix
just snowblocks block remove "Team desk" -w Tidewell --as nora
```

The first `share` stops with `not_confirmed` and says what happens. Mia is told of Team desk once, at the end of her rail, and of no Trying it. Adam still has it behind Slack, now without `"personal": true`. Sharing it again stops with `not_personal`. Felix is refused with `forbidden` and keeps his Gmail.

```sh
just snowblocks block arrange Handbook Drive --folder Reading -w Tidewell --as mia
just snowblocks block arrange Slack Reading --first -w Tidewell --as mia
just snowblocks block list -w Tidewell --as felix
just snowblocks block arrange --reset -w Tidewell --as mia
```

Mia's rail starts with Slack and the folder Reading, and the other blocks follow. Felix's is as before. Any member may do this, also a Viewer. The reset puts her back to the order in which the blocks were added, with her personal ones last.

Felix has Stripe and Xero off his rail, and nobody else has:

```sh
just snowblocks block list -w Tidewell --as felix | jq '.off_rail[].name'
just snowblocks block arrange Linear --off -w Tidewell --as felix
just snowblocks block edit Linear --name Tasks -w Tidewell --as nora
just snowblocks block list -w Tidewell --as felix | jq '.off_rail[].name'
just snowblocks block arrange Tasks Stripe --back -w Tidewell --as felix
just snowblocks block arrange Xero --first -w Tidewell --as felix
just snowblocks block edit Tasks --name Linear -w Tidewell --as nora
```

The second list has Tasks beside Stripe and Xero. Then Tasks and Stripe stand at the end of his rail, and Xero at the start. `off_rail` is empty for everyone else throughout.

**The page in Settings.** Nora is an Admin. She takes Linear off her rail and adds an app for herself:

```sh
just snowblocks block arrange Linear --off -w Tidewell --as nora
just snowblocks block add Diary diary.example --personal -w Tidewell --as nora
```

As `nora`, open **Settings**, **Workspace**, **Blocks**. Linear is still there, and nothing says that she has Diary. **Edit Linear** and **Remove Linear** open the same windows as on its page, and closing them leads back to the button. While the page is open, add and remove one as Adam, and it follows:

```sh
just snowblocks block add Notes notes.example -w Tidewell --as adam
just snowblocks block remove Notes -w Tidewell --as adam
just snowblocks block arrange Linear --back -w Tidewell --as nora
just snowblocks block remove Diary -w Tidewell --as nora
```

As `mia`, **Workspace** has no **Blocks**.

In browsers, sign in as `mia` and as `adam` in separate sessions. As Mia open **HubSpot, opens app.hubspot.com outside Snowblocks**. Her page has **Open HubSpot** and no **Edit**. The page of **Travel** has it. As Adam open **Sales, folder of 2 blocks**, then HubSpot, then **Edit**, type another **Name** and leave the form open. Then:

```sh
just snowblocks block edit HubSpot --name "Sales desk" -w Tidewell --as nora
```

Mia's heading changes without a reload. Adam's form keeps what he typed and offers **Use saved name** and **Keep my name**. **Save** does nothing until he chooses.

Leave Mia's page open and remove the block she looks at:

```sh
just snowblocks block remove "Sales desk" -w Tidewell --as nora
```

Her page says **Block unavailable** without a reload, and the block is gone from her rail. It stays away until the next `just fresh`.

As Mia, open the menu of **Calendar**, then **Move to** and **Create a folder**. The rail shows **New folder**, also in a second session of hers and not in Adam's. **Reset your rail…** puts her back to the order in which the blocks were added.

## Gotchas

- `block list` is in the order of the person who asks, with their folders. `api listBlocks` has everyone's list in the order of adding, and the person's own order in `layout`.
- A block that is missing in a layout is shown at the end, so leaving one out does not hide it. `block arrange BLOCK --off` does.
- What a change relies on is read right before each command. A conflict appears only with an old `--version` under `api`.
- `block watch` goes on until you stop it, so give it `--changes` or `--seconds`. Without `--after` it hears only what happens after it started. Take the position before the change.
- With `--after`, a block can be `saved` instead of `added` or `edited`, because nobody can tell whether it was there.
- An address that is a single word, such as `Gmail`, is refused with `no_address_of_app`, because it is mostly a second app. A name in someone's own network needs `http://` before it.
- A personal block is removed, never taken off the rail, so `--off` refuses it.
- A block that was shared cannot be made personal again. Remove it and add a personal one.
- An operator with access to the database can read personal blocks. No member can.
- Many seeded apps are real sites. The page of a block proves the address, so there is no need to open them.
- On a narrow screen the rail is behind **Open navigation**.
