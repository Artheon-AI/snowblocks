# Blocks and personal layouts

A workspace has blocks that lead to the apps a team uses. Everyone sees the same blocks, and each member arranges them in a rail of their own.

## Sub-features

- **Add, edit, remove**, for the Owner and Admins.
- **Open:** a block's page shows the address, and its link opens the app.
- **Live changes:** open pages of others follow without a reload.
- **Conflicts:** a second change to the same field is never saved over the first.
- **Personal layout:** order and folders, the same on all devices of one member.

## How to get to it

- Open: the block in the rail, or search with **Search** or Cmd+K or Ctrl+K. In a folder, open the folder first.
- Add: **Add a block** at the end of the rail, in search, or **Add an app** in **Get started**.
- Edit and remove: **Edit** and **Remove** on the block's page.
- Arrange: drag in the rail. Or open the menu of a block or folder with a right click or Shift+F10, then **Move to**. The same menu has **Folder settings** on a folder and **Reset your rail…**.

## Driving it

```sh
AT=$(just snowblocks api listBlocks --as mia --workspace Tidewell | jq .position)
just snowblocks api addBlock --as adam --workspace Tidewell --name Notion --destination https://www.notion.so/ --paint slate --glyph book
just snowblocks api editBlock --as nora --workspace Tidewell --block Notion --set '{"name":"Team notes"}'
just snowblocks api follow --as mia --workspace Tidewell --after $AT --changes 2
just snowblocks api removeBlock --as nora --workspace Tidewell --block "Team notes"
just snowblocks api listBlocks --as mia --workspace Tidewell
```

Mia is told of both changes in order, with `"ended": "changes"`. The last list has no Notion.

```sh
just snowblocks api editBlock --as felix --workspace Tidewell --block Linear --set '{"name":"Taken"}'
just snowblocks api editBlock --as oscar --workspace Tidewell --block Linear --set '{"name":"Taken"}'
just snowblocks api editBlock --as nora --workspace Tidewell --block Linear --set '{"name":"Tasks"}'
just snowblocks api editBlock --as adam --workspace Tidewell --block Tasks --version 1 --set '{"name":"Old view"}'
just snowblocks api editBlock --as adam --workspace Tidewell --block Tasks --set '{"name":"Linear"}'
```

Felix, an Editor, and Oscar, an outsider, are refused with `forbidden`. The edit from an old version is refused with `block_changed`.

```sh
just snowblocks api arrangeBlocks --as mia --workspace Tidewell --layout '{"entries":[{"block":"Slack"},{"folder":{"folder_id":"0b0f3a52-6c1e-4d57-a3c9-2f1f6f5b7a10","name":"Reading","paint":"pink","blocks":["Handbook","Drive"]}}],"changed":{}}'
just snowblocks api listBlocks --as mia --workspace Tidewell
just snowblocks api listBlocks --as felix --workspace Tidewell
```

`layout` has the folder for Mia, and Felix's is as before. Any member may do this, also a Viewer. Mia's rail starts with Slack and Reading, and the other blocks follow.

In browsers, sign in as `mia` and as `adam` in separate sessions. As Mia open **HubSpot, opens app.hubspot.com outside Snowblocks**. Her page has **Open HubSpot** and no **Edit**. As Adam open **Sales, folder of 2 blocks**, then HubSpot, then **Edit**, type another **Name** and leave the form open. Then:

```sh
just snowblocks api editBlock --as nora --workspace Tidewell --block HubSpot --set '{"name":"Sales CRM"}'
```

Mia's heading changes without a reload. Adam's form keeps what he typed and offers **Use saved name** and **Keep my name**. **Save** does nothing until he chooses.

Leave Mia's page open and remove the block she looks at:

```sh
just snowblocks api removeBlock --as nora --workspace Tidewell --block "Sales CRM"
```

Her page says **Block unavailable** without a reload, and the block is gone from her rail. It stays away until the next `just fresh`.

As Mia, open the menu of **Calendar**, then **Move to** and **Create a folder**. The rail shows **New folder**, also in a second session of hers and not in Adam's. **Reset your rail…** puts her back to the order in which the blocks were added.

## Gotchas

- `blocks` in the answer is everyone's list in the order of adding. The order of a person is in `layout`, which is empty until they arrange something.
- A block that is missing in a layout is shown at the end, so leaving one out does not hide it.
- `--version` and `--seen` are read right before each command. A conflict appears only when you set an old `--version`.
- `follow` without `--after` hears only what happens after it started. Take the position before the change.
- Many seeded apps are real sites. The page of a block proves the address, so there is no need to open them.
- On a narrow screen the rail is behind **Open navigation**.
